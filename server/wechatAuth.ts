import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';

export interface WechatUser {
  openid: string;
  nickname: string;
  avatar: string;
}

const COOKIE_NAME = 'hok_wx_user';
const COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 天
const RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getConfig() {
  const appId = (process.env.WECHAT_APP_ID || '').trim();
  const appSecret = (process.env.WECHAT_APP_SECRET || '').trim();
  const sessionSecret = (
    process.env.SESSION_SECRET ||
    appSecret ||
    RUNTIME_FALLBACK_SECRET
  ).trim();
  const verifyName = (process.env.WECHAT_VERIFY_NAME || '').trim();
  const verifyContent = (process.env.WECHAT_VERIFY_CONTENT || '').trim();

  return {
    appId,
    appSecret,
    sessionSecret,
    verifyName,
    verifyContent,
    wechatEnabled: Boolean(appId && appSecret),
  };
}

function signPayload(data: unknown, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken<T>(token: string, secret: string): T | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};

  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function sanitizeReturnTo(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  return trimmed;
}

function appendAuthErrorParam(returnTo: string): string {
  const sep = returnTo.includes('?') ? '&' : '?';
  if (returnTo.includes('wx_auth_err=1')) return returnTo;
  return `${returnTo}${sep}wx_auth_err=1`;
}

function getOrigin(req: Request): string {
  const proto = req.protocol || 'http';
  const host = req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function setSignedUserCookie(res: Response, req: Request, user: WechatUser, secret: string): void {
  const token = signPayload(user, secret);
  const securePart = req.secure ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${COOKIE_MAX_AGE_SEC}${securePart}`
  );
}

export function mountWechatAuth(app: Express): void {
  const startupCfg = getConfig();
  if (startupCfg.verifyName && startupCfg.verifyContent) {
    const safeName = startupCfg.verifyName.replace(/^\/+/, '');
    app.get(`/${safeName}`, (_req, res) => {
      res.type('text/plain; charset=utf-8').send(startupCfg.verifyContent);
    });
  }

  app.get('/api/auth/status', (req, res) => {
    const cfg = getConfig();
    const cookies = parseCookies(req);
    const rawToken = cookies[COOKIE_NAME];
    const user = rawToken ? verifyToken<WechatUser>(rawToken, cfg.sessionSecret) : null;
    res.json({
      wechatEnabled: cfg.wechatEnabled,
      user: user && user.openid ? user : null,
    });
  });

  app.get('/api/auth/wechat', (req, res) => {
    const cfg = getConfig();
    const returnTo = sanitizeReturnTo(req.query.returnTo);

    if (!cfg.wechatEnabled) {
      res.redirect(appendAuthErrorParam(returnTo));
      return;
    }

    const origin = getOrigin(req);
    const redirectUri = `${origin}/api/auth/wechat/callback`;
    const state = signPayload(
      { returnTo, exp: Date.now() + 10 * 60 * 1000 },
      cfg.sessionSecret
    );

    const authUrl = new URL('https://open.weixin.qq.com/connect/oauth2/authorize');
    authUrl.searchParams.set('appid', cfg.appId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'snsapi_userinfo');
    authUrl.searchParams.set('state', state);

    res.redirect(`${authUrl.toString()}#wechat_redirect`);
  });

  app.get('/api/auth/wechat/callback', async (req, res) => {
    const cfg = getConfig();
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
    const parsedState = stateRaw
      ? verifyToken<{ returnTo: string; exp: number }>(stateRaw, cfg.sessionSecret)
      : null;

    const returnTo = sanitizeReturnTo(parsedState?.returnTo);

    if (!cfg.wechatEnabled || !code || !parsedState || Date.now() > parsedState.exp) {
      res.redirect(appendAuthErrorParam(returnTo));
      return;
    }

    try {
      const tokenUrl = new URL('https://api.weixin.qq.com/sns/oauth2/access_token');
      tokenUrl.searchParams.set('appid', cfg.appId);
      tokenUrl.searchParams.set('secret', cfg.appSecret);
      tokenUrl.searchParams.set('code', code);
      tokenUrl.searchParams.set('grant_type', 'authorization_code');

      const tokenRes = await fetch(tokenUrl.toString());
      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        openid?: string;
        errcode?: number;
      };

      if (!tokenData.access_token || !tokenData.openid) {
        res.redirect(appendAuthErrorParam(returnTo));
        return;
      }

      const infoUrl = new URL('https://api.weixin.qq.com/sns/userinfo');
      infoUrl.searchParams.set('access_token', tokenData.access_token);
      infoUrl.searchParams.set('openid', tokenData.openid);
      infoUrl.searchParams.set('lang', 'zh_CN');

      const infoRes = await fetch(infoUrl.toString());
      const infoData = (await infoRes.json()) as {
        openid?: string;
        nickname?: string;
        headimgurl?: string;
        errcode?: number;
      };

      if (infoData.errcode && infoData.errcode !== 0) {
        res.redirect(appendAuthErrorParam(returnTo));
        return;
      }

      const rawNickname = (infoData.nickname || '微信玩家').trim();
      const nickname = [...rawNickname].slice(0, 12).join('') || '微信玩家';
      const avatar = (infoData.headimgurl || '').replace(/^http:\/\//i, 'https://');

      const user: WechatUser = {
        openid: infoData.openid || tokenData.openid,
        nickname,
        avatar,
      };

      setSignedUserCookie(res, req, user, cfg.sessionSecret);
      res.redirect(returnTo);
    } catch {
      res.redirect(appendAuthErrorParam(returnTo));
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const securePart = req.secure ? '; Secure' : '';
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${securePart}`
    );
    res.json({ ok: true });
  });
}

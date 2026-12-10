import { useCallback, useEffect, useState } from 'react';

export interface WechatUser {
  openid: string;
  nickname: string;
  avatar: string;
}

interface AuthStatusResponse {
  wechatEnabled: boolean;
  user: WechatUser | null;
}

export function useWechatAuth() {
  const [wechatEnabled, setWechatEnabled] = useState(false);
  const [wxUser, setWxUser] = useState<WechatUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const isWechatBrowser =
    typeof navigator !== 'undefined' && /MicroMessenger/i.test(navigator.userAgent);

  const startWechatAuth = useCallback(() => {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    window.location.href = `/api/auth/wechat?returnTo=${encodeURIComponent(returnTo)}`;
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadAuthStatus() {
      try {
        const res = await fetch('/api/auth/status', { credentials: 'include' });
        if (!res.ok) {
          if (!cancelled) setAuthLoading(false);
          return;
        }
        const data = (await res.json()) as AuthStatusResponse;
        if (cancelled) return;

        setWechatEnabled(Boolean(data.wechatEnabled));
        setWxUser(data.user || null);

        const params = new URLSearchParams(window.location.search);
        const hasAuthErr = params.get('wx_auth_err') === '1';

        if (data.wechatEnabled && isWechatBrowser && !data.user && !hasAuthErr) {
          const returnTo = `${window.location.pathname}${window.location.search}`;
          window.location.replace(`/api/auth/wechat?returnTo=${encodeURIComponent(returnTo)}`);
          return;
        }
      } catch {
        // 忽略网络检测异常，回退免登录模式
      } finally {
        if (!cancelled) {
          setAuthLoading(false);
        }
      }
    }

    loadAuthStatus();
    return () => {
      cancelled = true;
    };
  }, [isWechatBrowser]);

  return {
    wechatEnabled,
    isWechatBrowser,
    wxUser,
    authLoading,
    startWechatAuth,
  };
}

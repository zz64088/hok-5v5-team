export function KplHonorCrest({ className = 'h-12 w-12' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="kplGoldGrad" x1="12" y1="8" x2="68" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF0B8" />
          <stop offset="45%" stopColor="#E6BE53" />
          <stop offset="100%" stopColor="#9E7416" />
        </linearGradient>
        <linearGradient id="kplCoreGrad" x1="40" y1="22" x2="40" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="50%" stopColor="#F5D77F" />
          <stop offset="100%" stopColor="#F43F5E" />
        </linearGradient>
      </defs>

      {/* 外层菱形战甲边框 */}
      <path
        d="M40 4L70 20L64 56L40 76L16 56L10 20L40 4Z"
        stroke="url(#kplGoldGrad)"
        strokeWidth="2.5"
        fill="#0B1326"
        fillOpacity="0.9"
      />
      <path
        d="M40 10L64 23L59 53L40 69L21 53L16 23L40 10Z"
        stroke="url(#kplGoldGrad)"
        strokeOpacity="0.45"
        strokeWidth="1.2"
      />

      {/* 双剑交叉轮廓 */}
      <path
        d="M22 22L58 58M58 22L22 58"
        stroke="url(#kplGoldGrad)"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M20 27L27 20M60 27L53 20"
        stroke="#FFF0B8"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* 峡谷水晶核心 */}
      <path
        d="M40 22L52 40L40 58L28 40L40 22Z"
        fill="url(#kplCoreGrad)"
        stroke="#FFF3C4"
        strokeWidth="1.8"
      />
      <path d="M40 28L46 40L40 52L34 40L40 28Z" fill="#070B14" fillOpacity="0.55" />
      <circle cx="40" cy="40" r="2.6" fill="#FFF3C4" />
    </svg>
  );
}

export function BlueCrystalIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2L19 9L16 20L12 22L8 20L5 9L12 2Z"
        fill="#0EA5E9"
        fillOpacity="0.28"
        stroke="#38BDF8"
        strokeWidth="1.8"
      />
      <path d="M12 5L16 10L12 19L8 10L12 5Z" fill="#7DD3FC" fillOpacity="0.75" />
    </svg>
  );
}

export function RedCrystalIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2L19 9L16 20L12 22L8 20L5 9L12 2Z"
        fill="#F43F5E"
        fillOpacity="0.28"
        stroke="#FB7185"
        strokeWidth="1.8"
      />
      <path d="M12 5L16 10L12 19L8 10L12 5Z" fill="#FDA4AF" fillOpacity="0.75" />
    </svg>
  );
}

export function KplDivider({ className = '' }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center gap-2 ${className}`} aria-hidden="true">
      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-amber-400/50 to-amber-300/80" />
      <div className="h-2 w-2 rotate-45 border border-amber-200 bg-amber-400/80 shadow-[0_0_8px_rgba(245,215,127,0.8)]" />
      <div className="h-px flex-1 bg-gradient-to-l from-transparent via-amber-400/50 to-amber-300/80" />
    </div>
  );
}

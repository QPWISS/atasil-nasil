export function DeliveryRiderSvg({
  variant = 'ride',
  className = '',
}: {
  variant?: 'ride' | 'wave';
  className?: string;
}) {
  const isWave = variant === 'wave';

  return (
    <svg
      viewBox="0 0 240 190"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* هالة دائرية ناعمة خلف السائق مثل الفيديو بهوية ألواننا */}
      <circle
        cx="124"
        cy="98"
        r="64"
        fill={isWave ? 'rgba(255, 255, 255, 0.12)' : 'rgba(51, 153, 255, 0.14)'}
      />
      <circle
        cx="148"
        cy="72"
        r="26"
        fill={isWave ? 'rgba(51, 153, 255, 0.22)' : 'rgba(0, 51, 102, 0.06)'}
      />

      {/* أيقونات عائمة صغيرة في ترويسة الدخول */}
      {isWave && (
        <g className="rider-float-icons" opacity="0.88">
          <g transform="translate(26, 46)">
            <rect width="26" height="26" rx="8" fill="rgba(255,255,255,0.18)" stroke="rgba(255,255,255,0.35)" strokeWidth="1.2" />
            <path d="M8 10h10l-1 8H9l-1-8zm2-2a3 3 0 0 1 6 0" stroke="#F5F5DC" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </g>
          <g transform="translate(194, 42)">
            <circle cx="12" cy="12" r="12" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.3)" strokeWidth="1.2" />
            <path d="M12 6.5a3.8 3.8 0 0 0-3.8 3.8c0 2.9 3.8 7.2 3.8 7.2s3.8-4.3 3.8-7.2A3.8 3.8 0 0 0 12 6.5zm0 5.1a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8z" fill="#F5F5DC" />
          </g>
          <circle cx="48" cy="112" r="3" fill="#7CC4FF" />
          <circle cx="204" cy="96" r="2.5" fill="#F5F5DC" />
        </g>
      )}

      {/* خطوط سرعة أثناء دخول وخروج الدراجة */}
      {!isWave && (
        <g className="rider-speed-lines" stroke="#3399FF" strokeLinecap="round">
          <line x1="12" y1="86" x2="42" y2="86" strokeWidth="3.5" opacity="0.7" />
          <line x1="20" y1="100" x2="44" y2="100" strokeWidth="2.5" opacity="0.55" />
          <line x1="8" y1="114" x2="34" y2="114" strokeWidth="3" opacity="0.65" />
        </g>
      )}

      {/* ظل أرضي */}
      <ellipse
        cx="124"
        cy="166"
        rx="74"
        ry="9"
        fill={isWave ? 'rgba(0, 18, 42, 0.34)' : 'rgba(0, 51, 102, 0.14)'}
      />

      <g className={!isWave ? 'rider-chassis-bob' : undefined}>
        {/* صندوق التوصيل الخلفي */}
        <g>
          <rect x="44" y="76" width="48" height="39" rx="9" fill="#003366" />
          <rect x="44" y="76" width="48" height="11" rx="5.5" fill="#3399FF" />
          <rect x="57" y="93" width="22" height="4" rx="2" fill="#F5F5DC" opacity="0.9" />
          <rect x="61" y="100" width="14" height="3.5" rx="1.75" fill="#7CC4FF" opacity="0.85" />
          <rect x="58" y="115" width="20" height="6" rx="2.5" fill="#002244" />
        </g>

        {/* العجلة الخلفية */}
        <g className={!isWave ? 'rider-wheel' : undefined} style={{ transformOrigin: '78px 146px' }}>
          <circle cx="78" cy="146" r="19" fill="#0F1F33" />
          <circle cx="78" cy="146" r="11" fill="#E6F2FF" />
          <circle cx="78" cy="146" r="5" fill="#3399FF" />
          <line x1="78" y1="135" x2="78" y2="157" stroke="#003366" strokeWidth="2" />
          <line x1="67" y1="146" x2="89" y2="146" stroke="#003366" strokeWidth="2" />
        </g>

        {/* العجلة الأمامية */}
        <g className={!isWave ? 'rider-wheel' : undefined} style={{ transformOrigin: '170px 146px' }}>
          <circle cx="170" cy="146" r="19" fill="#0F1F33" />
          <circle cx="170" cy="146" r="11" fill="#E6F2FF" />
          <circle cx="170" cy="146" r="5" fill="#3399FF" />
          <line x1="170" y1="135" x2="170" y2="157" stroke="#003366" strokeWidth="2" />
          <line x1="159" y1="146" x2="181" y2="146" stroke="#003366" strokeWidth="2" />
        </g>

        {/* جسم السكوتر */}
        <g>
          <path
            d="M57 140 C57 120 72 114 96 114 L128 114 C135 114 139 118 139 125 L139 142 L61 142 Z"
            fill="#1967B8"
          />
          <path
            d="M64 131 C71 124 84 121 101 121 L120 121"
            stroke="#7CC4FF"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {/* أرضية القدم */}
          <path d="M105 142 L152 142 L156 131 L111 131 Z" fill="#002244" />
          {/* الدرع الأمامي */}
          <path
            d="M145 140 L156 85 C157 79 163 76 169 79 C177 83 183 98 183 117 L177 140 Z"
            fill="#3399FF"
          />
          <path
            d="M158 87 C167 91 174 104 175 125"
            stroke="#E6F2FF"
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.72"
          />
          {/* الرفرف الأمامي */}
          <path d="M153 135 C162 124 179 124 188 135" stroke="#003366" strokeWidth="7.5" strokeLinecap="round" />
          {/* المصباح الأمامي */}
          <ellipse cx="174" cy="87" rx="6.5" ry="8" fill="#F5F5DC" stroke="#003366" strokeWidth="2.5" />
          <path
            d="M181 83 L212 74 L212 100 L181 91 Z"
            fill={isWave ? 'rgba(245, 245, 220, 0.22)' : 'rgba(51, 153, 255, 0.16)'}
          />
          {/* المقود والمرآة */}
          <path d="M156 76 L165 74" stroke="#002244" strokeWidth="5.5" strokeLinecap="round" />
          <path d="M159 73 L161 65" stroke="#002244" strokeWidth="2.5" strokeLinecap="round" />
          <ellipse cx="163" cy="63" rx="5.5" ry="3.5" fill="#E6F2FF" stroke="#003366" strokeWidth="2" />
          {/* المقعد */}
          <path d="M85 108 C92 102 115 102 124 109 L119 116 L83 116 Z" fill="#002244" />
        </g>

        {/* سائق التوصيل */}
        <g>
          {/* الساق والحذاء */}
          <path
            d="M112 110 L131 119 L133 138"
            stroke="#003366"
            strokeWidth="11.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <ellipse cx="138" cy="140" rx="10" ry="5" fill="#0F1F33" />

          {/* الجاكيت */}
          <path
            d="M103 72 C103 63 111 59 122 60 C131 61 135 70 133 83 L128 108 L102 108 Z"
            fill="#003366"
          />
          <path d="M117 65 L113 106" stroke="#3399FF" strokeWidth="4" strokeLinecap="round" />

          {/* الذراع الأمامية على المقود */}
          <path
            d="M126 75 L144 81 L157 76"
            stroke="#1967B8"
            strokeWidth="9.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="158" cy="76" r="4.8" fill="#F2C6A0" />

          {/* ذراع التحية الملوّحة في شاشة الدخول */}
          {isWave && (
            <g className="rider-wave-arm" style={{ transformOrigin: '106px 72px' }}>
              <path
                d="M106 72 L91 53 L98 37"
                stroke="#3399FF"
                strokeWidth="9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="99" cy="35" r="5.5" fill="#F2C6A0" />
            </g>
          )}

          {/* الرأس والوجه */}
          <circle cx="123" cy="48" r="14.5" fill="#F2C6A0" />
          <circle cx="130.5" cy="48" r="1.9" fill="#002244" />
          <path d="M127 54.5 C129.8 57.2 133.5 56.6 135 54.5" stroke="#002244" strokeWidth="1.9" strokeLinecap="round" />

          {/* الخوذة الكحلية مع شريط أزرق سماوي */}
          <path
            d="M106 48 C106 34 116 28 127 29 C136 30 141 36 141 44 L111 46 C109 46 106 47 106 48 Z"
            fill="#003366"
          />
          <path d="M111 39 C120 33 131 33 139 38" stroke="#3399FF" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M135 42 L145 43" stroke="#3399FF" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  );
}

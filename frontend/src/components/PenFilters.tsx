/**
 * SVG filters that make printed geometry look drawn with a pen. Referenced from CSS:
 * `#pen-rough` for icons (globals.css `svg.lucide`), `#pen-wobble` for chart marks and `.drawn`.
 * Rendered once in the root layout; zero-size and hidden from assistive tech.
 */
export function PenFilters() {
  return (
    <svg aria-hidden width="0" height="0" style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}>
      <defs>
        <filter id="pen-rough" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="3" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="1.1" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter id="pen-wobble" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.4" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        {/* A ballpoint line: the wobble of a hand, plus fine grain where the ball skips and the ink thins. */}
        <filter id="ballpoint" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="11" result="w" />
          <feDisplacementMap in="SourceGraphic" in2="w" scale="2" xChannelSelector="R" yChannelSelector="G" result="d" />
          <feTurbulence type="fractalNoise" baseFrequency="1.3" numOctaves="1" seed="2" result="g" />
          <feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -2.4 0 0 0 2.05" result="skip" />
          <feComposite in="d" in2="skip" operator="in" />
        </filter>
        {/* The same ink for chart lines. Measured in the chart's own space: a straight income or "today"
            line has a zero-height (or zero-width) box, which would clip a bounding-box filter to nothing. */}
        <filter id="ballpoint-line" filterUnits="userSpaceOnUse" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="11" result="w" />
          <feDisplacementMap in="SourceGraphic" in2="w" scale="2" xChannelSelector="R" yChannelSelector="G" result="d" />
          <feTurbulence type="fractalNoise" baseFrequency="1.3" numOctaves="1" seed="2" result="g" />
          <feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -2.4 0 0 0 2.05" result="skip" />
          <feComposite in="d" in2="skip" operator="in" />
        </filter>
      </defs>
    </svg>
  );
}

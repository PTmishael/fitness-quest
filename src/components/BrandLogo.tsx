/** The coach's own logo, small, at the end of the top bar (D-106). Transparent PNG in its brand green; a white copy for the charcoal workout screen. */
export function BrandLogo({ alt, className = "h-11 w-auto", light = false }: { alt: string; className?: string; light?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={light ? "/brand-logo-light.png" : "/brand-logo.png"} alt={alt} width={219} height={256} className={`shrink-0 ${className}`} />;
}

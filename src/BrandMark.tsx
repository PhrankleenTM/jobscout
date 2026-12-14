// The Job Scout symbol, in the light and dark brand variants.
export default function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ height: size }} aria-hidden="true">
      <img className="brand-mark-light" src="/brand/core/jobscout-symbol-full-light.svg" alt="" width={size} height={size} />
      <img className="brand-mark-dark" src="/brand/core/jobscout-symbol-full-dark.svg" alt="" width={size} height={size} />
    </span>
  );
}

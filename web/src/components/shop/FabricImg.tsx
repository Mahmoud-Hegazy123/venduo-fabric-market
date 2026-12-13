import { parseSwatch } from "@/lib/brand/engine";

/**
 * A fabric photo, or for a colour without one, the fabric's texture tinted to that colour: a photo of
 * the same fabric (or its kind) in grey, blended (soft light) over the colour read from the supplier's chip,
 * so the colour stays close to the chip and the weave still shows.
 */
export function FabricImg({ src, alt, className, width, height, loading }: { src: string; alt: string; className?: string; width?: number; height?: number; loading?: "lazy" | "eager" }) {
  const swatch = parseSwatch(src);
  if (!swatch) return <img className={className} src={src} alt={alt} width={width} height={height} loading={loading} decoding="async" />;
  return (
    <span className={className} role="img" aria-label={alt} style={{ display: "block", width: "100%", ...(className ? {} : { height: "100%" }), overflow: "hidden", backgroundColor: swatch.hex }}>
      <img
        src={swatch.texture}
        alt=""
        loading={loading}
        decoding="async"
        style={{ display: "block", width: "100%", height: "100%", objectFit: "cover", mixBlendMode: "soft-light", filter: "grayscale(1) contrast(1.4)" }}
      />
    </span>
  );
}

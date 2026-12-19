import Image from "next/image";
import type { CSSProperties } from "react";
import { BrandMark, type BrandMarkPalette } from "./BrandMark";
import { BrandWordmark, type BrandWordmarkPalette } from "./BrandWordmark";

export type BrandLogoProps = {
  variant?: "mark" | "wordmark" | "horizontal" | "vertical";
  className?: string;
  alt?: string;
  priority?: boolean;
  size?: number;
  raster?: boolean;
  markColors?: Partial<BrandMarkPalette>;
  wordmarkColors?: Partial<BrandWordmarkPalette>;
};

const assets = {
  mark: { src: "/brand/zhijing-mark-512.png", width: 512, height: 512 },
  horizontal: { src: "/brand/zhijing-horizontal.png", width: 1743, height: 738 },
  vertical: { src: "/brand/zhijing-vertical.png", width: 653, height: 1084 },
} as const;

export function BrandLogo({ variant = "mark", className, alt = "知径", priority = false, size, raster = false, markColors, wordmarkColors }: BrandLogoProps) {
  if (variant === "wordmark") {
    return <BrandWordmark className={className} aria-label={alt} role="img" size={size ?? 316} colors={wordmarkColors} />;
  }
  const asset = assets[variant];
  const width = size ?? asset.width;
  const height = size ? Math.round(size * asset.height / asset.width) : asset.height;
  if (raster) {
    return <Image className={className} src={asset.src} alt={alt} width={width} height={height} priority={priority} unoptimized />;
  }
  if (variant === "mark") {
    return <BrandMark className={className} aria-label={alt} role="img" size={width} colors={markColors} />;
  }
  if (variant === "horizontal") {
    return <span className={`brand-logo-lockup${className ? ` ${className}` : ""}`} style={{ "--brand-lockup-width": `${width}px`, "--brand-lockup-height": `${height}px` } as CSSProperties} role="img" aria-label={alt}>
      <BrandMark className="brand-logo-mark" aria-hidden="true" size={512} colors={markColors} />
      <BrandWordmark className="brand-logo-wordmark" aria-hidden="true" size={316} colors={wordmarkColors} />
    </span>;
  }
  return <Image className={className} src={asset.src} alt={alt} width={width} height={height} priority={priority} />;
}

import { useId, type CSSProperties, type SVGProps } from "react";

/**
 * Every visible color in the mark is exposed separately. Pass `colors` for a
 * component instance, or override the matching `--zhijing-*` CSS variable.
 */
export type BrandMarkPalette = {
  leftArcStart: string;
  leftArcEnd: string;
  rightArcStart: string;
  rightArcEnd: string;
  arcOutline: string;
  connector: string;
  connectorOutline: string;
  starStart: string;
  starEnd: string;
  starOutline: string;
  topNode: string;
  centerNode: string;
  bottomNode: string;
  leftNode: string;
  rightNode: string;
  nodeOutline: string;
};

export const defaultBrandMarkPalette: BrandMarkPalette = {
  leftArcStart: "#18b9c1",
  leftArcEnd: "#075a9b",
  rightArcStart: "#18b9c1",
  rightArcEnd: "#075a9b",
  arcOutline: "#063f6c",
  connector: "#fff8e9",
  connectorOutline: "#163f60",
  starStart: "#f39b0b",
  starEnd: "#ffd766",
  starOutline: "#f5a20d",
  topNode: "#fff8e9",
  centerNode: "#fff8e9",
  bottomNode: "#fff8e9",
  leftNode: "#159caf",
  rightNode: "#f2a31a",
  nodeOutline: "#163f60",
};

type BrandMarkCssProperties = CSSProperties & Record<`--zhijing-${string}`, string>;

const paletteVariables: Record<keyof BrandMarkPalette, `--zhijing-${string}`> = {
  leftArcStart: "--zhijing-left-arc-start",
  leftArcEnd: "--zhijing-left-arc-end",
  rightArcStart: "--zhijing-right-arc-start",
  rightArcEnd: "--zhijing-right-arc-end",
  arcOutline: "--zhijing-arc-outline",
  connector: "--zhijing-connector",
  connectorOutline: "--zhijing-connector-outline",
  starStart: "--zhijing-star-start",
  starEnd: "--zhijing-star-end",
  starOutline: "--zhijing-star-outline",
  topNode: "--zhijing-node-top",
  centerNode: "--zhijing-node-center",
  bottomNode: "--zhijing-node-bottom",
  leftNode: "--zhijing-node-left",
  rightNode: "--zhijing-node-right",
  nodeOutline: "--zhijing-node-outline",
};

export type BrandMarkProps = Omit<SVGProps<SVGSVGElement>, "color"> & {
  size?: number | string;
  colors?: Partial<BrandMarkPalette>;
};

export function BrandMark({ size = 128, colors, className, style, ...props }: BrandMarkProps) {
  const gradientScope = useId().replaceAll(":", "");
  const variableOverrides = Object.entries(colors ?? {}).reduce<BrandMarkCssProperties>((result, [key, value]) => {
    if (value) result[paletteVariables[key as keyof BrandMarkPalette]] = value;
    return result;
  }, {} as BrandMarkCssProperties);

  const leftArcGradient = `${gradientScope}-left-arc`;
  const rightArcGradient = `${gradientScope}-right-arc`;
  const starGradient = `${gradientScope}-star`;

  return (
    <svg
      {...props}
      className={`brand-mark-svg${className ? ` ${className}` : ""}`}
      data-brand-mark=""
      viewBox="0 0 128 128"
      width={size}
      height={size}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ ...variableOverrides, ...style }}
    >
      <defs>
        <linearGradient id={leftArcGradient} x1="32" y1="35" x2="32" y2="112" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--zhijing-left-arc-start, #18b9c1)" />
          <stop offset="1" stopColor="var(--zhijing-left-arc-end, #075a9b)" />
        </linearGradient>
        <linearGradient id={rightArcGradient} x1="96" y1="35" x2="96" y2="112" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--zhijing-right-arc-start, #18b9c1)" />
          <stop offset="1" stopColor="var(--zhijing-right-arc-end, #075a9b)" />
        </linearGradient>
        <linearGradient id={starGradient} x1="54" y1="36" x2="72" y2="16" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--zhijing-star-start, #f39b0b)" />
          <stop offset="1" stopColor="var(--zhijing-star-end, #ffd766)" />
        </linearGradient>
      </defs>

      <g data-logo-part="outer-arcs">
        <path d="M47 35C29 42 18 60 21 82C23 99 35 109 52 111" stroke="var(--zhijing-arc-outline, #063f6c)" strokeWidth="8.5" strokeLinecap="round" />
        <path d="M81 35C99 42 110 60 107 82C105 99 93 109 76 111" stroke="var(--zhijing-arc-outline, #063f6c)" strokeWidth="8.5" strokeLinecap="round" />
        <path data-logo-part="left-arc" d="M47 35C29 42 18 60 21 82C23 99 35 109 52 111" stroke={`url(#${leftArcGradient})`} strokeWidth="7" strokeLinecap="round" />
        <path data-logo-part="right-arc" d="M81 35C99 42 110 60 107 82C105 99 93 109 76 111" stroke={`url(#${rightArcGradient})`} strokeWidth="7" strokeLinecap="round" />
      </g>

      <path
        data-logo-part="star"
        d="M64 10L67.6 25.1L79 30L67.6 34.9L64 42L60.4 34.9L49 30L60.4 25.1L64 10Z"
        fill={`url(#${starGradient})`}
        stroke="var(--zhijing-star-outline, #f5a20d)"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />

      <g aria-hidden="true" stroke="var(--zhijing-connector-outline, #163f60)" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M64 58V99" />
        <path d="M59.5 58.5L42 74" />
        <path d="M68.5 58.5L86 74" />
        <path d="M38.5 83C40.5 93 46 99 55 103" />
        <path d="M89.5 83C87.5 93 82 99 73 103" />
      </g>
      <g data-logo-part="connections" stroke="var(--zhijing-connector, #fff8e9)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M64 58V99" />
        <path d="M59.5 58.5L42 74" />
        <path d="M68.5 58.5L86 74" />
        <path d="M38.5 83C40.5 93 46 99 55 103" />
        <path d="M89.5 83C87.5 93 82 99 73 103" />
      </g>

      <circle data-logo-part="node-top" cx="64" cy="53" r="6.4" fill="var(--zhijing-node-top, #fff8e9)" stroke="var(--zhijing-node-outline, #163f60)" strokeWidth="1.2" />
      <circle data-logo-part="node-center" cx="64" cy="78" r="6.7" fill="var(--zhijing-node-center, #fff8e9)" stroke="var(--zhijing-node-outline, #163f60)" strokeWidth="1.2" />
      <circle data-logo-part="node-bottom" cx="64" cy="104" r="7" fill="var(--zhijing-node-bottom, #fff8e9)" stroke="var(--zhijing-node-outline, #163f60)" strokeWidth="1.2" />
      <circle data-logo-part="node-left" cx="38" cy="78" r="6.1" fill="var(--zhijing-node-left, #159caf)" stroke="var(--zhijing-node-outline, #163f60)" strokeWidth="1.4" />
      <circle data-logo-part="node-right" cx="90" cy="78" r="6.1" fill="var(--zhijing-node-right, #f2a31a)" stroke="var(--zhijing-node-outline, #163f60)" strokeWidth="1.4" />
    </svg>
  );
}

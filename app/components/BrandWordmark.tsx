import { useId, type CSSProperties, type SVGProps } from "react";

export type BrandWordmarkPalette = {
  knowledgeStart: string;
  knowledgeEnd: string;
  pathStart: string;
  pathEnd: string;
};

export const defaultBrandWordmarkPalette: BrandWordmarkPalette = {
  knowledgeStart: "#18aebe",
  knowledgeEnd: "#0b5d9e",
  pathStart: "#0d75aa",
  pathEnd: "#123f76",
};

type BrandWordmarkCssProperties = CSSProperties & Record<`--zhijing-word-${string}`, string>;

const paletteVariables: Record<keyof BrandWordmarkPalette, `--zhijing-word-${string}`> = {
  knowledgeStart: "--zhijing-word-knowledge-start",
  knowledgeEnd: "--zhijing-word-knowledge-end",
  pathStart: "--zhijing-word-path-start",
  pathEnd: "--zhijing-word-path-end",
};

export type BrandWordmarkProps = Omit<SVGProps<SVGSVGElement>, "color"> & {
  size?: number | string;
  colors?: Partial<BrandWordmarkPalette>;
};

const KNOWLEDGE_PATH = "M509 340V452H345V476V611H486V721H222C232 755 240 789 247 824L133 847C113 733 75 618 21 546C48 531 95 497 117 477C142 514 165 560 185 611H225V477V452H40V340H217C201 224 155 99 25 6C50 -12 94 -59 110 -84C206 -14 265 80 299 178C348 117 405 42 438 -10L518 90C490 123 382 248 330 299C333 312 335 326 337 340ZM651 126V649H796V126ZM536 761V-58H651V14H796V-43H917V761Z";
const PATH_PATH = "M240 846C198 779 110 698 31 650C49 626 78 577 91 550C184 611 286 708 352 800ZM266 628C208 530 110 432 21 370C39 341 69 276 77 249C104 271 132 295 160 322V-88H281V457C314 499 344 541 369 583ZM963 446C916 478 831 520 754 556C821 614 878 679 919 753L834 803L814 798H392V690H726C625 582 462 491 307 443C332 419 362 374 378 344C475 379 572 426 660 485C747 443 847 390 898 351ZM714 227H905V337H394V227H592V45H339V-64H959V45H714Z";

export function BrandWordmark({ size = 158, colors, className, style, ...props }: BrandWordmarkProps) {
  const gradientScope = useId().replaceAll(":", "");
  const variableOverrides = Object.entries(colors ?? {}).reduce<BrandWordmarkCssProperties>((result, [key, value]) => {
    if (value) result[paletteVariables[key as keyof BrandWordmarkPalette]] = value;
    return result;
  }, {} as BrandWordmarkCssProperties);
  const knowledgeGradient = `${gradientScope}-knowledge`;
  const pathGradient = `${gradientScope}-path`;

  return (
    <svg
      {...props}
      className={`brand-wordmark-svg${className ? ` ${className}` : ""}`}
      data-brand-wordmark=""
      viewBox="0 0 158 88"
      width={size}
      height={typeof size === "number" ? Math.round(size * 88 / 158) : undefined}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ ...variableOverrides, ...style }}
    >
      <defs>
        <linearGradient id={knowledgeGradient} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--zhijing-word-knowledge-start, #18aebe)" />
          <stop offset="1" stopColor="var(--zhijing-word-knowledge-end, #0b5d9e)" />
        </linearGradient>
        <linearGradient id={pathGradient} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--zhijing-word-path-start, #0d75aa)" />
          <stop offset="1" stopColor="var(--zhijing-word-path-end, #123f76)" />
        </linearGradient>
      </defs>

      <g data-wordmark-part="knowledge" transform="translate(0 74) scale(.08 -.08)">
        <path d={KNOWLEDGE_PATH} fill={`url(#${knowledgeGradient})`} />
      </g>
      <g data-wordmark-part="path" transform="translate(79 74) scale(.08 -.08)">
        <path d={PATH_PATH} fill={`url(#${pathGradient})`} />
      </g>
    </svg>
  );
}

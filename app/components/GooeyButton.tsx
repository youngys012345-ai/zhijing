"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

type GooeyButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
};

export function GooeyFilter() {
  return (
    <svg className="gooey-filter" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <filter id="zhijing-goo">
          <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blur" />
          <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7" result="goo" />
          <feBlend in="SourceGraphic" in2="goo" />
        </filter>
      </defs>
    </svg>
  );
}

export function GooeyButton({ children, className = "", ...props }: GooeyButtonProps) {
  return (
    <button className={`gooey-button ${className}`.trim()} {...props}>
      <span className="gooey-button__content">{children}</span>
      <span className="gooey-button__blobs" aria-hidden="true"><span /><span /><span /></span>
    </button>
  );
}

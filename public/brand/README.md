# 知径可编辑 Logo

网页内优先使用 `app/components/BrandMark.tsx`。它是透明背景的内联 SVG，所有图形都保持为独立矢量组件。

```tsx
import { BrandMark } from "@/app/components/BrandMark";

<BrandMark
  size={96}
  colors={{
    leftArcStart: "#29d3cf",
    leftArcEnd: "#1665b5",
    rightNode: "#ffc247",
    connector: "#fffaf0",
  }}
/>
```

也可以通过 CSS 统一换色：

```css
.my-logo {
  --zhijing-left-arc-start: #29d3cf;
  --zhijing-left-arc-end: #1665b5;
  --zhijing-right-arc-start: #29d3cf;
  --zhijing-right-arc-end: #1665b5;
  --zhijing-star-start: #f39b0b;
  --zhijing-star-end: #ffd766;
  --zhijing-node-left: #159caf;
  --zhijing-node-right: #f2a31a;
  --zhijing-node-top: #fff8e9;
  --zhijing-node-center: #fff8e9;
  --zhijing-node-bottom: #fff8e9;
  --zhijing-node-outline: #163f60;
  --zhijing-connector: #fff8e9;
  --zhijing-connector-outline: #163f60;
}
```

`zhijing-mark-editable.svg` 是同一图形的独立 SVG 资产。直接作为 `<img>` 使用时可在文件中修改变量的默认值；需要从页面 CSS 动态换色时，应把 SVG 内联或使用 `BrandMark` 组件。

## 可编辑中文字标

`app/components/BrandWordmark.tsx` 提供独立的“知径”矢量字标，两个字分别使用独立渐变：

```tsx
import { BrandWordmark } from "@/app/components/BrandWordmark";

<BrandWordmark
  size={220}
  colors={{
    knowledgeStart: "#2dd4bf",
    knowledgeEnd: "#0e7490",
    pathStart: "#2563eb",
    pathEnd: "#172554",
  }}
/>
```

使用 `BrandLogo` 时，可以通过 `wordmarkColors` 修改组合标中的字标，也可以用 `variant="wordmark"` 单独渲染字标。独立文件为 `zhijing-wordmark-editable.svg`。

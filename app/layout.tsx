import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "知径 · AI 学习工作台",
  description: "把碎片化 AI 对话沉淀为持续生长的知识地图。",
  icons: {
    icon: [
      { url: "/brand/zhijing-mark-editable.svg?v=20260921-2", type: "image/svg+xml" },
      { url: "/brand/zhijing-app-icon-64.png", sizes: "64x64", type: "image/png" },
      { url: "/brand/zhijing-app-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/brand/zhijing-mark-editable.svg?v=20260921-2",
    apple: "/zhijing-logo-180.png",
  },
  openGraph: {
    title: "知径 · AI 学习工作台",
    description: "把碎片化 AI 对话沉淀为持续生长的知识地图。",
    siteName: "知径",
    locale: "zh_CN",
    type: "website",
    images: [{ url: "/brand/zhijing-social-card.png", width: 1200, height: 630, alt: "知径" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "知径 · AI 学习工作台",
    description: "把碎片化 AI 对话沉淀为持续生长的知识地图。",
    images: ["/brand/zhijing-social-card.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

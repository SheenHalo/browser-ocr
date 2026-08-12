import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Browser OCR | 本地文字识别",
  description: "在浏览器本地运行 PP-OCRv6，不上传图片。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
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

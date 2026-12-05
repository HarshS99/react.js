import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Almanet — Multi-Agent Research & Task Assistant",
  description:
    "Full-stack AI workspace powered by Next.js, React, Node.js, and a Python Multi-Agent Engine.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

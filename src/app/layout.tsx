import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RPC Scorecard",
  description:
    "Live verification of public Ethereum RPC providers against block-header commitments, streaming from SQD Portal.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

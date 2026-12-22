import type { Metadata } from "next";

export const metadata: Metadata = { title: "Personal signs lab · SignRelay", robots: { index: false, follow: false } };

export default function AdaptLabLayout({ children }: Readonly<{ children: React.ReactNode }>) { return children; }

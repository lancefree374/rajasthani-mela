import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Rajasthani Mela | Entry & Badge Management',
  description: 'Rajasthani Mela entry scanning and print-ready badge management',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="font-sans">{children}</body>
    </html>
  );
}

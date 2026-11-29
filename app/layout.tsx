import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Meḥfil-e-Yash Entry Scanner',
  description: 'Day-wise QR code check-in system for event entry management',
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

import type { Metadata, Viewport } from 'next';
import { ConfirmDialogProvider } from '../components/ConfirmDialog';
import { ToastProvider } from '../components/Toast';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://baligya.cloud'),
  title: {
    default: 'Baligya Partner Dashboard',
    template: '%s | Baligya POS',
  },
  description: 'View daily sales, inventory expenses, top products, and utang audit reports remotely in real-time.',
  keywords: ['Baligya', 'POS', 'Point of Sale', 'Store Dashboard', 'Sales Tracker', 'Inventory Management'],
  authors: [{ name: 'Baligya Team' }],
  openGraph: {
    title: 'Baligya Partner Dashboard',
    description: 'Real-time sales, inventory, and expense monitoring for your Baligya POS store.',
    url: 'https://baligya.cloud',
    siteName: 'Baligya POS',
    images: [
      {
        url: '/icon.png',
        width: 512,
        height: 512,
        alt: 'Baligya POS Logo',
      },
    ],
    locale: 'en_US',
    type: 'website',
  },
  icons: {
    icon: '/icon.png',
    apple: '/icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#16a34a',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>
          <ConfirmDialogProvider>{children}</ConfirmDialogProvider>
        </ToastProvider>
      </body>
    </html>
  );
}


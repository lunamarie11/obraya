import type { Metadata, Viewport } from 'next';

// ADR-031: ObraYa Delivery instalable (agregar a la pantalla de inicio). En
// iPhone es requisito para recibir avisos push (iOS 16.4+).
export const metadata: Metadata = {
  title: 'ObraYa Delivery',
  manifest: '/delivery.webmanifest',
  appleWebApp: { capable: true, title: 'ObraYa Delivery', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#f97316',
};

export default function DeliveryLayout({ children }: { children: React.ReactNode }) {
  return children;
}

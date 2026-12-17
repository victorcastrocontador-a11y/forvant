import type { Metadata, Viewport } from 'next';
import { Inter, Manrope } from 'next/font/google';
import { THEME_SCRIPT } from '@/components/Theme';
import { Providers } from './providers';
import './styles/forvant-ui.css';
import './styles/app.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const manrope = Manrope({ subsets: ['latin'], weight: ['600', '700', '800'], variable: '--font-manrope', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Forvant Atendimento', template: '%s · Forvant Atendimento' },
  description: 'Central de atendimento da FORVANT Contabilidade Estratégica',
  icons: { icon: '/forvant-ui/img/favicon.png' },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#072A20' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${manrope.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

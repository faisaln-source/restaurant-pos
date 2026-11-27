import { useState } from 'react';
import { openExternalUrl } from '../lib/tauri';
import { Button } from '../components/ui/button';

export default function SupportPage({ about = false }: { about?: boolean }) {
  const [details] = useState(() => ({
    team: import.meta.env.VITE_DEVELOPER_NAME || 'Make Wise Digital Solutions',
    email: import.meta.env.VITE_SUPPORT_EMAIL || 'makewisedigitalsolution@gmail.com',
    phone: import.meta.env.VITE_SUPPORT_PHONE || '+917012080365',
  }));
  return <section className="mx-auto max-w-xl space-y-5 p-2">
    <h1 className="text-2xl font-bold">{about ? 'About Restaurant POS' : 'Contact support'}</h1>
    <div className="rounded-2xl border bg-card p-5 space-y-4">
      {about ? <>
        <p>Restaurant POS helps your team manage tables, orders, kitchen tickets and customer bills.</p>
        <p className="text-sm text-muted-foreground">Developed by {details.team || 'the Restaurant POS development team'}.</p>
      </> : <>
        <p>For help with an issue, contact our support team. Include the screen name, what happened and the steps that caused it. Never send passwords or license keys.</p>
        {details.phone && <Button className="w-full h-12" onClick={() => void openExternalUrl(`tel:${details.phone.replace(/[^+\d]/g, '')}`)}>Call {details.phone}</Button>}
        {details.email && <Button variant="outline" className="w-full h-12" onClick={() => void openExternalUrl(`mailto:${details.email}?subject=${encodeURIComponent('Restaurant POS support request')}`)}>Email {details.email}</Button>}
        {!details.phone && !details.email && <p className="text-sm text-muted-foreground">Support contact details will appear here once configured by the application provider.</p>}
      </>}
    </div>
  </section>;
}

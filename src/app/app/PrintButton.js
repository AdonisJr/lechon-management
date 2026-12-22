'use client';

export default function PrintButton({ label = 'Print', className = 'btn y' }) {
  return <button type="button" className={className} onClick={() => window.print()}>{label}</button>;
}

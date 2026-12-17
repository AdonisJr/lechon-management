'use client';

export default function PrintButton() {
  return <button type="button" className="btn y" onClick={() => window.print()}>Print</button>;
}

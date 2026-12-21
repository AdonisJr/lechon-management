'use client';

import { useEffect, useRef, useState } from 'react';

const MAX_SIDE = 800; // pixels on the longest side: enough to recognise a face, small enough to keep (about 50–80 KB)

/** Shrinks a picture to a small JPEG data URL. Phones turn the picture upright when it is drawn. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('unreadable'));
      i.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    let data = canvas.toDataURL('image/jpeg', 0.72);
    if (data.length > 450_000) data = canvas.toDataURL('image/jpeg', 0.5);
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * An optional photo for a form, sent as the field "photo". "Take photo" opens the camera on a phone;
 * "choose a picture" picks one already taken. Clears itself when its form is reset after saving.
 */
export default function PhotoField({ label = 'Photo of who collected' }) {
  const [data, setData] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const box = useRef(null);
  const camera = useRef(null);
  const library = useRef(null);

  useEffect(() => {
    const form = box.current?.closest('form');
    const clear = () => { setData(''); setProblem(''); };
    form?.addEventListener('reset', clear);
    return () => form?.removeEventListener('reset', clear);
  }, []);

  async function pick(event) {
    const file = event.target.files?.[0];
    event.target.value = ''; // the same picture can be picked again
    if (!file) return;
    setBusy(true);
    setProblem('');
    try {
      setData(await shrink(file));
    } catch {
      setProblem('That picture could not be opened. Try another.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="photofield" ref={box}>
      <span className="label">{label} <span className="muted">(optional)</span></span>
      <input type="hidden" name="photo" value={data} />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
      <input ref={library} type="file" accept="image/*" hidden onChange={pick} />
      {data ? (
        <div className="photopreview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={data} alt="The photo to save" />
          <span>
            <button type="button" className="btn ghost small" onClick={() => camera.current.click()}>Retake</button>{' '}
            <button type="button" className="linkbtn small" onClick={() => setData('')}>Remove</button>
          </span>
        </div>
      ) : (
        <div className="photobtns">
          <button type="button" className="btn ghost small" onClick={() => camera.current.click()} disabled={busy}>
            {busy ? 'Getting the photo…' : 'Take photo'}
          </button>
          <button type="button" className="linkbtn small" onClick={() => library.current.click()} disabled={busy}>or choose a picture</button>
        </div>
      )}
      {problem && <p className="say bad" role="alert">{problem}</p>}
    </div>
  );
}

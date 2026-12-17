'use client';

import { useEffect, useRef } from 'react';

/** A sideways-scrolling timeline that opens at the given position, such as an hour before the day's first cooking. */
export default function TimelineScroll({ to, children }) {
  const box = useRef(null);
  useEffect(() => { if (box.current) box.current.scrollLeft = to; }, [to]);
  return <div className="tl-scroll" ref={box}>{children}</div>;
}

// Home page "What our patients say": our Google reviews (4★ and up) in a slow
// two-row, two-direction marquee. Data: GET /api/public/google-reviews/
// (backend content_management/google_reviews.py; default source is a stored
// export, no Google call), fetched when the section nears the viewport.
// Hidden entirely when there is nothing to show.
//
// Google attribution: author name links to their Google profile, "Google"
// on every card, "Reviews from Google Maps" under the section. The headline
// rating and count are exactly what Google reports.
//
// Mobile (360px): 280px cards, the page never scrolls sideways (section is
// overflow-hidden), tap-and-hold pauses. Reduced motion: no animation, a
// swipeable row instead.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { publicApi } from "../api/axios";

type Review = {
  id: string;
  rating: number;
  text: string;
  author: string;
  author_url: string | null;
  author_photo: string | null;
  time: string;
  url: string | null;
};

type ReviewsData = {
  available: boolean;
  rating?: number | null;
  count?: number | null;
  reviews_url?: string | null;
  write_review_url?: string | null;
  reviews: Review[];
};

const GoogleG: React.FC<{ className?: string }> = ({ className = "h-4 w-4" }) => (
  <svg viewBox="0 0 48 48" className={className} aria-hidden>
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);

const AVATAR_COLORS = ["#0EA5E9", "#635bff", "#10b981", "#f97316", "#ec4899", "#14b8a6"];

const Stars: React.FC<{ value: number; size?: string }> = ({ value, size = "text-base" }) => {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span className={`relative inline-block leading-none tracking-[2px] ${size}`} aria-label={`${value} out of 5 stars`} role="img">
      <span className="text-gray-300" aria-hidden>★★★★★</span>
      <span className="absolute inset-0 overflow-hidden whitespace-nowrap text-[#FBBC04]" style={{ width: `${pct}%` }} aria-hidden>
        ★★★★★
      </span>
    </span>
  );
};

const Avatar: React.FC<{ review: Review; index: number }> = ({ review, index }) => {
  const [broken, setBroken] = useState(false);
  if (review.author_photo && !broken) {
    return (
      <img
        src={review.author_photo}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setBroken(true)}
        className="h-10 w-10 flex-none rounded-full object-cover"
      />
    );
  }
  return (
    <div
      className="grid h-10 w-10 flex-none place-items-center rounded-full text-[15px] font-bold text-white"
      style={{ background: AVATAR_COLORS[index % AVATAR_COLORS.length] }}
      aria-hidden
    >
      {review.author.trim().charAt(0).toUpperCase()}
    </div>
  );
};

const ReviewCard: React.FC<{ review: Review; index: number }> = ({ review, index }) => (
  <article className="flex w-[280px] flex-none flex-col gap-3.5 rounded-[20px] border border-slate-200 bg-white p-[18px] transition duration-300 hover:-translate-y-1 hover:shadow-[0_14px_34px_rgba(14,165,233,0.15)] sm:w-[340px] sm:p-[22px]">
    <div className="flex items-center justify-between">
      <Stars value={review.rating} size="text-[15px]" />
      {review.url ? (
        <a href={review.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800" aria-label="Read this review on Google">
          <GoogleG /> Google
        </a>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><GoogleG /> Google</span>
      )}
    </div>
    <p className="line-clamp-4 text-[14.5px] leading-relaxed text-slate-700">{review.text}</p>
    <div className="mt-auto flex items-center gap-3">
      <Avatar review={review} index={index} />
      <div className="min-w-0">
        {review.author_url ? (
          <a href={review.author_url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-semibold text-slate-900 hover:underline">
            {review.author}
          </a>
        ) : (
          <span className="block truncate text-sm font-semibold text-slate-900">{review.author}</span>
        )}
        {review.time && <span className="text-xs text-slate-500">{review.time}</span>}
      </div>
    </div>
  </article>
);

// Repeat the list until a row is long enough to loop without gaps.
function fill(list: Review[], min: number): Review[] {
  if (list.length === 0) return [];
  const out: Review[] = [];
  while (out.length < min) out.push(...list);
  return out;
}

const Row: React.FC<{ items: Review[]; reverse?: boolean; offset?: number; paused: boolean }> = ({ items, reverse, offset = 0, paused }) => {
  const seconds = Math.max(40, items.length * 9);
  return (
    <div
      className="gr-row flex w-max gap-4 sm:gap-5"
      style={{
        animation: `gr-scroll ${seconds}s linear infinite`,
        animationDirection: reverse ? "reverse" : "normal",
        animationPlayState: paused ? "paused" : "running",
      }}
    >
      {[0, 1].map((copy) =>
        items.map((r, i) => (
          <div key={`${copy}-${i}`} aria-hidden={copy === 1 ? true : undefined} className="flex">
            <ReviewCard review={r} index={i + offset} />
          </div>
        ))
      )}
    </div>
  );
};

const GoogleReviews: React.FC = () => {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [data, setData] = useState<ReviewsData | null>(null);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    setReduced(mq.matches);
    const on = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);

  // Fetch only when the section is close to the viewport.
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "300px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    publicApi
      .get<ReviewsData>("public/google-reviews/")
      .then((d) => alive && setData(d && Array.isArray(d.reviews) ? d : { available: false, reviews: [] }))
      .catch(() => alive && setData({ available: false, reviews: [] }));
    return () => {
      alive = false;
    };
  }, [visible]);

  const reviews = useMemo(() => (data?.available ? data.reviews : []), [data]);
  // Two rows from 4 reviews. With 6+ each row gets its own half; with 4-5,
  // both rows show every review, the second rotated so the same card never
  // sits above itself.
  const twoRows = reviews.length >= 4;
  const [rowA, rowB] = useMemo(() => {
    if (!twoRows) return [fill(reviews, 8), [] as Review[]];
    const half = Math.ceil(reviews.length / 2);
    if (reviews.length >= 6) return [fill(reviews.slice(0, half), 8), fill(reviews.slice(half), 8)];
    const rotated = [...reviews.slice(half), ...reviews.slice(0, half)];
    return [fill(reviews, 8), fill(rotated, 8)];
  }, [reviews, twoRows]);

  // Before data (or when there is none) keep only an invisible anchor for the observer.
  if (!data || reviews.length === 0) {
    return <section ref={ref} aria-hidden className="h-px" />;
  }

  const rating = typeof data.rating === "number" ? data.rating : null;
  const count = typeof data.count === "number" ? data.count : null;

  return (
    <section ref={ref} className="overflow-hidden bg-white py-14 sm:py-16" aria-labelledby="gr-title">
      <style>{`@keyframes gr-scroll{to{transform:translateX(-50%)}}`}</style>

      <div className="mx-auto mb-8 max-w-7xl px-4 sm:mb-10 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-[13px] font-bold uppercase tracking-[0.12em] text-primary">Patient stories</div>
            <h2 id="gr-title" className="mt-2 text-[26px] font-extrabold tracking-tight text-gray-900 sm:text-3xl lg:text-4xl">
              What our patients say
            </h2>
            <p className="mt-2 text-base text-gray-600">Reviews from our patients on Google.</p>
          </div>

          {rating !== null && (
            <a
              href={data.reviews_url || undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-fit items-center gap-3.5 rounded-full border border-slate-200 bg-white py-2.5 pl-3 pr-5 shadow-[0_4px_20px_rgba(15,23,42,0.06)] transition hover:shadow-[0_6px_24px_rgba(14,165,233,0.18)]"
            >
              <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-white ring-1 ring-slate-200">
                <GoogleG className="h-[22px] w-[22px]" />
              </span>
              <span className="flex flex-col">
                <span className="flex items-center gap-2">
                  <span className="text-[28px] font-extrabold leading-none text-gray-900">{rating.toFixed(1)}</span>
                  <Stars value={rating} />
                </span>
                {count !== null && (
                  <span className="mt-1 text-xs text-slate-500">{count.toLocaleString("en-IN")} reviews on Google</span>
                )}
              </span>
            </a>
          )}
        </div>
      </div>

      {reduced ? (
        <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:px-6 lg:px-8">
          {reviews.map((r, i) => (
            <div key={r.id || i} className="flex snap-center">
              <ReviewCard review={r} index={i} />
            </div>
          ))}
        </div>
      ) : (
        <div
          className="flex flex-col gap-4 sm:gap-5 [mask-image:linear-gradient(90deg,transparent,#000_6%,#000_94%,transparent)]"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onTouchStart={() => setPaused(true)}
          onTouchEnd={() => setPaused(false)}
          onTouchCancel={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
        >
          <Row items={rowA} paused={paused} />
          {rowB.length > 0 && <Row items={rowB} reverse offset={3} paused={paused} />}
        </div>
      )}

      <div className="mx-auto mt-8 flex max-w-7xl flex-col items-center gap-3 px-4 sm:mt-9 sm:flex-row sm:justify-center">
        {data.reviews_url && (
          <a
            href={data.reviews_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-full items-center justify-center rounded-full border-[1.5px] border-gray-900 bg-white px-6 py-3 text-sm font-semibold text-gray-900 transition hover:bg-gray-900 hover:text-white sm:w-auto"
          >
            See all reviews on Google →
          </a>
        )}
        {data.write_review_url && (
          <a
            href={data.write_review_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-full items-center justify-center rounded-full bg-primary px-6 py-3 text-sm font-semibold text-white transition hover:opacity-90 sm:w-auto"
          >
            Write a review
          </a>
        )}
      </div>
      <p className="mt-4 text-center text-[11px] text-slate-400">Reviews from Google Maps</p>
    </section>
  );
};

export default GoogleReviews;

import { Link } from 'react-router-dom';

// Full-width landing banner with heading, subheading, and a CTA into the catalog.
export default function Hero() {
  return (
    <section className="w-full bg-gradient-to-b from-orange-50 to-white py-20 px-6">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="text-4xl font-bold tracking-tight text-neutral-900 sm:text-5xl">
          Sound, Simplified.
        </h1>
        <p className="mt-4 text-lg text-neutral-600">
          Thoughtfully designed audio and accessories for everyday life.
        </p>
        <Link
          to="/products"
          className="mt-8 inline-block rounded-md bg-orange-600 px-6 py-3 text-sm font-semibold text-white hover:bg-orange-700"
        >
          Shop Now
        </Link>
      </div>
    </section>
  );
}

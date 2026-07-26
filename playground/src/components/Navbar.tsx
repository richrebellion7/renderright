import { Link } from 'react-router-dom';
import FeatureBadges from './FeatureBadges';

// Top-level site navigation: wordmark, primary links, and the FeatureBadges strip beneath.
export default function Navbar() {
  return (
    <header className="w-full border-b border-neutral-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link to="/" className="text-xl font-bold tracking-tight text-neutral-900">
          Lumen
        </Link>
        <nav className="flex gap-6 text-sm font-medium text-neutral-600">
          <Link to="/" className="hover:text-neutral-900">
            Home
          </Link>
          <Link to="/products" className="hover:text-neutral-900">
            Products
          </Link>
        </nav>
      </div>
      <div className="bg-neutral-100">
        <FeatureBadges />
      </div>
    </header>
  );
}

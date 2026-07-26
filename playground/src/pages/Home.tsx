import Navbar from '../components/Navbar';
import Hero from '../components/Hero';
import ProductGrid from '../components/ProductGrid';
import Footer from '../components/Footer';
import { products } from '../data/products';

// Landing page: hero banner followed by the first 3 products as "Featured Products".
export default function Home() {
  const featuredProducts = products.slice(0, 3);

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <Hero />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-16">
        <h2 className="mb-8 text-2xl font-bold text-neutral-900">Featured Products</h2>
        <ProductGrid products={featuredProducts} />
      </main>
      <Footer />
    </div>
  );
}

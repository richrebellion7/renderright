import Navbar from '../components/Navbar';
import ProductGrid from '../components/ProductGrid';
import Footer from '../components/Footer';
import { products } from '../data/products';

// Catalog page: renders every product from the data file in a single grid.
export default function Products() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-16">
        <h2 className="text-2xl font-bold text-neutral-900">All Products</h2>
        <p className="mt-2 mb-8 text-neutral-500">Browse our full lineup of audio and desk accessories.</p>
        <ProductGrid products={products} />
      </main>
      <Footer />
    </div>
  );
}

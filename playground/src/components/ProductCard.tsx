import type { Product } from '../data/products';

interface ProductCardProps {
  product: Product;
}

// A single product tile: image, name, description, price, and an Add to Cart button.
export default function ProductCard({ product }: ProductCardProps) {
  return (
    <div className="w-full max-w-xs rounded-lg border border-neutral-200 bg-white shadow-sm">
      <img
        src={product.imageUrl}
        alt={product.name}
        className="w-full h-48 object-cover rounded-t-lg"
      />
      <div className="p-4">
        <div className="w-full">
          <h3 className="whitespace-nowrap text-base font-semibold text-neutral-900">{product.name}</h3>
        </div>
        <p className="mt-1 text-sm text-neutral-500">{product.description}</p>
        <p className="mt-3 text-lg font-bold text-orange-600">{product.price}</p>
        <button className="mt-4 w-full rounded-md bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700">
          Add to Cart
        </button>
      </div>
    </div>
  );
}

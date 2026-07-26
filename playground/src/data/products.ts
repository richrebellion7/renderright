// Static product catalog for the Lumen playground. No fetching — the app stays fully static.
export interface Product {
  id: string;
  name: string;
  description: string;
  price: string;
  imageUrl: string;
}

export const products: Product[] = [
  {
    id: 'wireless-earbuds',
    name: 'Wireless Earbuds Pro',
    description: 'Compact true-wireless earbuds with active noise cancellation and 30-hour battery life.',
    price: '$89',
    imageUrl: '/images/wireless-earbuds.svg',
  },
  {
    id: 'over-ear-headphones',
    name: 'Premium Noise-Cancelling Wireless Headphones — Studio Edition',
    description: 'Studio-tuned over-ear headphones with adaptive noise cancellation and plush memory-foam cushions.',
    price: '$249',
    imageUrl: '/images/over-ear-headphones.svg',
  },
  {
    id: 'portable-speaker',
    name: 'Portable Speaker',
    description: 'Pocket-sized speaker with rich, room-filling sound and a splash-resistant shell.',
    price: '$59',
    imageUrl: '/images/portable-speaker.svg',
  },
  {
    id: 'desk-lamp',
    name: 'Minimalist Desk Lamp',
    description: 'Warm, dimmable LED desk lamp with a solid walnut base and touch controls.',
    price: '$45',
    imageUrl: '/images/desk-lamp-walnut.svg',
  },
  {
    id: 'phone-stand',
    name: 'Adjustable Phone Stand',
    description: 'Anodized aluminum stand with adjustable viewing angles for calls and video.',
    price: '$29',
    imageUrl: '/images/phone-stand.svg',
  },
  {
    id: 'charging-dock',
    name: 'Fast Charging Dock',
    description: 'Three-device charging dock with fast-charge coils and a braided cable.',
    price: '$39',
    imageUrl: '/images/charging-dock.svg',
  },
];

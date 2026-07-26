// A slim row of promotional pill badges shown beneath the main nav row.
export default function FeatureBadges() {
  const badges = ['New Arrivals', 'Sale', 'Limited Edition', 'Free Shipping'];

  return (
    <div className="flex gap-2 px-4 py-2">
      {badges.map((badge) => (
        <span
          key={badge}
          className="whitespace-nowrap rounded-full bg-white px-5 py-1.5 text-sm font-medium text-neutral-600 shadow-sm"
        >
          {badge}
        </span>
      ))}
    </div>
  );
}

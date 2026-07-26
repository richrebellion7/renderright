// Simple site footer: copyright line and a few muted links. Deliberately defect-free.
export default function Footer() {
  return (
    <footer className="w-full border-t border-neutral-200 bg-white py-8 px-6">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 text-sm text-neutral-500 sm:flex-row sm:justify-between">
        <p>&copy; {new Date().getFullYear()} Lumen. All rights reserved.</p>
        <div className="flex gap-4">
          <a href="#" className="hover:text-neutral-700">
            Privacy
          </a>
          <a href="#" className="hover:text-neutral-700">
            Terms
          </a>
          <a href="#" className="hover:text-neutral-700">
            Contact
          </a>
        </div>
      </div>
    </footer>
  );
}

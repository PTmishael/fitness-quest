import { initials } from "@/lib/names";

export function Avatar({ name, hue, size = 40 }: { name: string; hue: number; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold uppercase"
      style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${hue} 45% 32%)`, color: `hsl(${hue} 90% 88%)` }}
    >
      {initials(name)}
    </span>
  );
}

import { cn } from "@/components/ui/cn";

const SIZES = { xs: "size-6 text-[10px]", sm: "size-8 text-xs", md: "size-10 text-sm", lg: "size-14 text-lg", xl: "size-20 text-2xl" } as const;

/** 42 profile photo, or initials on a color derived from the login. */
export function Avatar({ login, src, size = "md", className }: { login: string; src?: string | null; size?: keyof typeof SIZES; className?: string }) {
  const hue = [...login].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span
      className={cn("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold uppercase ring-1 ring-line-strong", SIZES[size], className)}
      style={src ? undefined : { background: `oklch(0.32 0.06 ${hue})`, color: `oklch(0.88 0.08 ${hue})` }}
      aria-hidden
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- small remote avatars; next/image adds nothing here
        <img src={src} alt="" className="size-full object-cover" loading="lazy" />
      ) : (
        login.slice(0, 2)
      )}
    </span>
  );
}

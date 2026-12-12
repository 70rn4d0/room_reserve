import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <p className="font-mono text-sm text-brand">404</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">This page does not exist</h1>
        <p className="mt-2 font-mono text-sm text-muted">$ cd ~ </p>
        <ButtonLink href="/" className="mt-6">
          Back home
        </ButtonLink>
      </div>
    </main>
  );
}

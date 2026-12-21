import { NotFoundCard } from "@/components/not-found-card";

export default function NotFound() {
  return (
    <NotFoundCard
      title="We couldn't find that page"
      message="The address may be mistyped, or the page has moved. Check the link, or start again from the home page."
      actions={[
        { href: "/", label: "Go to the home page", primary: true },
        { href: "/login", label: "Staff sign in" },
      ]}
    />
  );
}

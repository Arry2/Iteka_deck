import { getPageSessionFor } from "@/lib/page-session";
import { getPlanUsage, getProducts } from "@/lib/queries";
import { ProductsClient } from "./products-client";
import { mediaFor } from "@/lib/media";

export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  const session = await getPageSessionFor({ products: ["sales", "shop"], permissions: ["products.write", "sales.write"] });
  const [products, usage] = await Promise.all([getProducts(session!.org.id), getPlanUsage(session!.org.id)]);
  const limits = session?.entitlements.limits ?? { products: 0, customers: 0, salesPerMonth: 0, users: 0 };
  const photos = await mediaFor(session.org.id, "product", products.map((p) => p.id));

  return (
    <ProductsClient
      initialProducts={products}
      initialPhotos={Object.fromEntries([...photos].map(([id, list]) => [id, list]))}
      productsUsed={usage.products}
      productsLimit={session?.entitlements.isOwner ? 100000 : limits.products}
      canCreate={session?.entitlements.isOwner || usage.products < limits.products}
    />
  );
}

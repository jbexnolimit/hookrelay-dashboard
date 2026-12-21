import { Suspense } from "react";
import { DeliveriesPage } from "@/components/deliveries/deliveries-page";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <DeliveriesPage />
    </Suspense>
  );
}

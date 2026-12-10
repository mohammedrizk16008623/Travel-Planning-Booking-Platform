// Checkout: the 3D boarding-pass kiosk on its own page, keeping the home page
// focused on discovery, planning, itineraries and stories.
import Checkout from "@/components/checkout/Checkout";
import Navbar from "@/components/site/Navbar";

export default function CheckoutPage() {
  return (
    <>
      <Navbar />
      <main>
        <Checkout />
      </main>
    </>
  );
}

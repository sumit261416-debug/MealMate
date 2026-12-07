import type { Metadata } from "next";
import Link from "next/link";
import { Contact } from "../Contact";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Privacy policy – MealMate",
  description: "What the MealMate and MealMate Partner apps collect, and why.",
};

export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p className="legal-note">For the MealMate and MealMate Partner apps. Last updated 4 December 2026.</p>
      <p>
        MealMate connects people with home kitchens near them. We collect only what we need to take an order and get it
        delivered. We don&apos;t show ads, we don&apos;t track you across other apps, and we don&apos;t sell your data.
      </p>

      <h2>What we collect from customers</h2>
      <ul>
        <li>Your name, email address, phone number and password. The password is stored in a form we can&apos;t read.</li>
        <li>The delivery addresses you save, with their position on the map.</li>
        <li>Your orders, meal plans, refunds, reviews and support requests.</li>
        <li>
          Your location while you use the app, if you allow it. It finds kitchens near you and pins the addresses you
          save. We don&apos;t follow your location in the background.
        </li>
      </ul>

      <h2>What we collect from kitchen partners</h2>
      <ul>
        <li>Your name, email address, phone number and password.</li>
        <li>Your kitchen&apos;s name, contact details, address, map position and menu.</li>
        <li>Your FSSAI licence and ID proof, which our team checks before approving your kitchen.</li>
        <li>Your orders and payouts.</li>
      </ul>

      <h2>What we record for security</h2>
      <p>
        When you sign in or change something important, we record the time and your internet (IP) address. This helps us
        find and stop misuse.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li>
          The kitchen you order from sees your order and, for delivery, the address. For meal plans it also sees your
          name and phone number.
        </li>
        <li>The person delivering your meal sees what they need to reach you.</li>
        <li>
          Customers see a kitchen&apos;s name, menu and distance. Once they order, they also see its address, map position
          and phone number. Only our team sees licences and ID proofs.
        </li>
        <li>Neon, the company that hosts our servers and database, stores the data for us in Singapore.</li>
        <li>Authorities, when the law requires it.</li>
      </ul>

      <h2>How long we keep it</h2>
      <p>
        We keep your data while you have an account. You can <Link href="/delete-account">delete your account</Link> at
        any time, which erases your personal details. We keep past orders, payments and security records for our
        accounts and to meet legal duties.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>You can refuse or turn off location access in your phone&apos;s settings.</li>
        <li>You can ask us for a copy of your data, or to correct or erase it.</li>
      </ul>

      <h2>Children</h2>
      <p>MealMate is for people aged 18 and over.</p>

      <h2>Changes</h2>
      <p>If this policy changes, we update this page and the date at the top.</p>

      <h2>Contact us</h2>
      <Contact />
    </>
  );
}

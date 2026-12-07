import type { Metadata } from "next";
import Link from "next/link";
import { Contact } from "../Contact";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Delete your account – MealMate",
  description: "How to delete your MealMate or MealMate Partner account.",
};

export default function DeleteAccountPage() {
  return (
    <>
      <h1>Delete your MealMate account</h1>
      <p>You can delete your account in the app. It takes effect straight away and can&apos;t be undone.</p>

      <h2>MealMate (customers)</h2>
      <ol>
        <li>Open the app and go to Account.</li>
        <li>Tap Delete account, then confirm.</li>
      </ol>

      <h2>MealMate Partner (kitchens)</h2>
      <ol>
        <li>Open the app and go to Profile.</li>
        <li>Tap Delete account, then confirm.</li>
      </ol>
      <p>If you have orders in progress, wait for them to finish first.</p>

      <h2>What is deleted</h2>
      <ul>
        <li>Your name, email address, phone number, password and saved addresses.</li>
        <li>For kitchens, also the address, map position, licence and ID proof.</li>
      </ul>

      <h2>What we keep</h2>
      <p>
        Past orders, payments and security records, without your contact details. See the{" "}
        <Link href="/privacy">privacy policy</Link>.
      </p>

      <h2>Can&apos;t open the app?</h2>
      <p>Contact us from the email address or phone number on your account, and we will delete it for you.</p>
      <Contact />
    </>
  );
}

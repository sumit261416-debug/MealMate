# Store par apps daalna

Dono apps ke liye jo text, jawab aur files chahiye, wo yahan hain. Store wala text English mein hai, seedha copy kar sakte ho.

| | MealMate (customer) | MealMate Partner (kitchen) |
|---|---|---|
| ID (pehle upload ke baad kabhi nahi badlega) | `com.mealmatencr.customer` | `com.mealmatencr.partner` |
| Android file | `store/builds/mealmate-mobile-1.0.0-1.aab` | `store/builds/mealmate-partner-1.0.0-1.aab` |
| Screenshots, Google Play | `store/screenshots/customer-android-*` | `store/screenshots/partner-android-*` |
| Screenshots, Apple (6.9" iPhone) | `store/screenshots/customer-iphone-*` | `store/screenshots/partner-iphone-*` |
| Icon aur banner (Google Play) | `store/graphics/customer-*` | `store/graphics/partner-*` |
| Category | Food & Drink | Business |

- Privacy policy: https://br-weathered-forest-bi3y7hkk-admin.compute.c-5.ap-southeast-1.aws.neon.tech/privacy
- Account delete karne ka page: https://br-weathered-forest-bi3y7hkk-admin.compute.c-5.ap-southeast-1.aws.neon.tech/delete-account

## Phone par seedha install (testing ke liye)

Ye link kisi ko bhi bhej sakte ho. Phone par kholo, download karo, aur "Install unknown apps" ki permission do.

- MealMate: https://br-weathered-forest-bi3y7hkk.storage.c-5.ap-southeast-1.aws.neon.tech/downloads/android/MealMate-1.0.0.apk
- MealMate Partner: https://br-weathered-forest-bi3y7hkk.storage.c-5.ap-southeast-1.aws.neon.tech/downloads/android/MealMate-Partner-1.0.0.apk

Har download lagbhag 95 MB ka hai, aur Neon ke free plan ke 5 GB mahine ke traffic mein gina jaata hai. Naya build banne par file dobara upload karo:

```bash
cd apps/api
neon buckets object put downloads/android/MealMate-1.0.0.apk --branch production --file ../../store/builds/mealmate-mobile-1.0.0-1.apk --content-type application/vnd.android.package-archive
```

## Upload se pehle

1. **Support email set karo:** admin panel → App content → Support. Wahi email privacy policy par dikhega, aur stores ise maangte hain.
2. **Privacy policy ek baar padh lo.** Company ka registered naam ho to usme jodna hoga.
3. **Domain:** apps mein abhi Neon ka lamba link hai. Apna domain lena hai to publish karne se pehle lo, kyunki purani install hui apps purana link hi use karti rahengi.
4. **`android-signing/` folder ka backup rakho** (Google Drive ya password manager). Har update isi key se sign hoga. Ise kisi ko mat bhejo, aur GitHub par mat daalo.

## Google Play

1. https://play.google.com/console par account banao ($25, ek baar).
2. **Create app** → naam neeche se copy karo → App → Free.
3. **Testing → Closed testing** mein `.aab` file upload karo.
4. Naye personal account ke liye Google ka niyam: **12 testers, lagataar 14 din.** Uske baad hi app public ho sakti hai. Company account par ye niyam nahi hai.
5. 14 din baad **Apply for production**.

Agli baar update dena ho to `apps/mobile/app.json` (ya `apps/partner/app.json`) mein `android.versionCode` 1 badhao aur chalao:

```bash
scripts/build-android.sh mobile     # ya: partner
```

## Apple App Store

1. https://developer.apple.com/programs par account banao ($99 har saal).
2. Account chalu hone par ye chalao. Apple login poochega, baaki Expo khud kar dega:

```bash
cd apps/mobile        # ya: apps/partner
eas build --platform ios
eas submit --platform ios
```

3. https://appstoreconnect.apple.com par text aur screenshots daalo, phir **Submit for Review**.

## Reviewer ke liye login

Dono stores poochte hain ki app ke andar kaise jaayein. Password `apps/api/.env` mein `DEMO_PASSWORD` hai.

- Customer app: `customer.demo@mealmate.local`
- Partner app: `kitchen.demo@mealmate.local`

Notes mein ye likho:

> MealMate serves Delhi NCR, India. The demo account has a saved address in Noida, so nearby kitchens appear wherever you are. Orders are for real food, not digital goods.

## Text: MealMate

**Name:** MealMate: Home Tiffin

**Subtitle (Apple):** Home kitchens near you

**Short description (Google):** Fresh home-cooked tiffins from verified kitchens near you in Delhi NCR.

**Keywords (Apple):** tiffin,home food,dabba,meal plan,pg,hostel,lunch,dinner,breakfast,thali,noida,delhi

**Description:**

> Miss home food? MealMate brings you fresh tiffins from home kitchens in your neighbourhood.
>
> • See kitchens near your PG, hostel or flat
> • Order breakfast, lunch or dinner
> • Choose delivery or pick it up yourself
> • Take a weekly or monthly meal plan
> • Follow your order from the kitchen to your door
>
> Our team checks every kitchen's FSSAI registration before it can take orders.
>
> MealMate is available in Delhi NCR.

## Text: MealMate Partner

**Name:** MealMate Partner

**Subtitle (Apple):** Run your home kitchen

**Short description (Google):** Take tiffin orders from people nearby and run your home kitchen with ease.

**Keywords (Apple):** home kitchen,tiffin,cook,home chef,food business,orders,menu,noida,delhi

**Description:**

> Cook at home and earn from it. MealMate Partner brings you orders from people who live nearby.
>
> • See new orders and move them along as you cook
> • Add dishes, set prices and daily limits
> • Open or close your kitchen any time
> • Choose delivery, pickup or both
> • Track your earnings and payouts
>
> To start, create an account and upload your FSSAI licence and ID proof. You can take orders once our team approves your kitchen.

## Privacy wale sawaal (Google "Data safety", Apple "App Privacy")

Sab data sirf app chalane ke liye hai (App functionality) aur user se juda hota hai. Ads ya tracking nahi hai.

| Data | Customer app | Partner app |
|---|---|---|
| Name, email, phone, user ID | Haan | Haan |
| Address | Haan | Haan |
| Precise location (sirf app khuli hone par) | Haan, optional | Haan |
| Purchase history | Haan | Nahi |
| Support messages | Haan | Nahi |
| Photos aur files (licence, ID proof) | Nahi | Haan |

- Data encrypted in transit? **Yes**
- Can users ask for their data to be deleted? **Yes**, upar wala page
- Is data shared with third parties? **No**
- Used for tracking? **No**

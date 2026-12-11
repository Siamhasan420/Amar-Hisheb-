# Amar Hisheb (আমার হিসেব) - প্রাথমিক PWA প্রোটোটাইপ

এটি Android ও Web-এ চালানোর উপযোগী একটি প্রাথমিক, offline-capable ওয়েব অ্যাপ প্রোটোটাইপ।

## এখন যেসব কাজ করা যায়
- পণ্য যোগ, স্টক দেখা ও সমন্বয়
- সাধারণ বিক্রি এবং বিক্রির ইতিহাস
- দোকানদার যোগ ও অর্ডার তৈরি
- অর্ডার গ্রহণের আগে প্রতিটি পণ্যের গৃহীত/ফেরত পরিমাণ কাস্টমাইজ
- Owner/Employee উভয়ের Accept করার ব্যবসায়িক workflow-এর প্রাথমিক UI (এই প্রোটোটাইপে লগইন/role security নেই)
- দোকানদারের রিপোর্ট, ইতিহাস ও সতর্কতা-স্তর
- ব্যবসা ও ব্যক্তিগত খরচ আলাদা রাখা
- বিক্রি, আনুমানিক লাভ ও ব্যবসার খরচের রিপোর্ট
- JSON ব্যাকআপ ও Restore
- PWA service worker দিয়ে আগে লোড হওয়ার পর offline shell

## Android ফোন থেকে চালানোর সহজ পথ
1. ZIP ফাইলটি Extract করুন।
2. GitHub-এ একটি নতুন repository তৈরি করুন।
3. Extract করা ফাইলগুলো repository-তে Upload করুন।
4. Repository Settings → Pages → Deploy from a branch → `main` → `/ (root)` নির্বাচন করে Save করুন।
5. Pages-এর দেওয়া HTTPS URL Chrome-এ খুলুন।
6. Chrome menu → Add to Home screen / Install app চাপুন।

বিকল্পভাবে StackBlitz বা Replit-এর মতো browser IDE-তে ফাইলগুলো Import করে preview চালানো যায়। GitHub Pages public repository হলে সোর্স কোড প্রকাশ্য হতে পারে, তাই কোনো গোপন তথ্য বা ব্যক্তিগত ডেটা repository-তে রাখবেন না।

## গুরুত্বপূর্ণ সীমাবদ্ধতা
এই ZIP হলো প্রথম কার্যকর prototype, পূর্ণ production release নয়।

এখনো যুক্ত হয়নি:
- Google OAuth login ও account recovery
- Owner/Employee authentication এবং server-enforced permissions
- Google Drive API backup/restore ও multi-device sync
- একাধিক ডিভাইসের conflict-safe synchronization
- দোকানদারের নিজস্ব login
- পূর্ণ payment collection, due settlement, returns/refunds ledger
- নিরীক্ষিত profit/loss accounting ও data encryption

বর্তমান ডেটা browser-এর localStorage-এ থাকে। Browser data clear করলে বা ফোন হারালে তথ্য হারাতে পারে। নিয়মিত JSON backup নিন। Google Drive backup বাস্তবে যুক্ত না হওয়া পর্যন্ত এটিকে একমাত্র কপি হিসেবে ব্যবহার করবেন না।

## হিসাবের সতর্কতা
অর্ডার Accept করার সময় প্রতিটি লাইনের গৃহীত + ফেরত পরিমাণ অর্ডার পরিমাণের সমান হতে হবে। কেবল গৃহীত পরিমাণ স্টক থেকে কমে এবং বিক্রির হিসাবে যোগ হয়। ফেরত পরিমাণ বিক্রি হিসেবে ধরা হয় না। দোকানদারের trust/risk level কেবল নথিভুক্ত রিপোর্টের ভিত্তিতে একটি সহায়ক সংকেত, চূড়ান্ত সিদ্ধান্ত নয়।

## পরবর্তী উন্নয়ন
Production version-এর জন্য secure backend/API বা carefully designed Google Drive sync protocol, Google OAuth consent configuration, employee access rules, encrypted local storage, migration, automated tests এবং backup restore tests প্রয়োজন।

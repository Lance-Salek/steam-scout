import { lazy } from "react";
import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { HomePage } from "./pages/HomePage";
import { NotFoundPage } from "./pages/NotFoundPage";

// Route-level code splitting keeps the charting library out of the first page load.
const GamePage = lazy(() => import("./pages/GamePage").then((module) => ({ default: module.GamePage })));
const SearchPage = lazy(() => import("./pages/SearchPage").then((module) => ({ default: module.SearchPage })));
const WishlistPage = lazy(() => import("./pages/WishlistPage").then((module) => ({ default: module.WishlistPage })));
const AdvisorPage = lazy(() => import("./pages/AdvisorPage").then((module) => ({ default: module.AdvisorPage })));
const AccountPage = lazy(() => import("./pages/AccountPage").then((module) => ({ default: module.AccountPage })));

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="app/:appid" element={<GamePage />} />
        <Route path="wishlist" element={<WishlistPage />} />
        <Route path="advisor" element={<AdvisorPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

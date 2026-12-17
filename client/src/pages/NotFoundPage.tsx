import { Link } from "react-router-dom";
import { EmptyState } from "../components/States";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

export function NotFoundPage() {
  useDocumentTitle("Page not found");
  return (
    <div className="container">
      <EmptyState title="Page not found">
        <p>That page doesn't exist. Try searching for a game instead.</p>
        <Link to="/" className="button">
          Back to deals
        </Link>
      </EmptyState>
    </div>
  );
}

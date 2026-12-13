import { Badge } from "@/components/ui/badge";

// Takes the place of the folder path while searching: what is searched for, and where.
export default function SearchScope({ query, scopes, active, onChange }) {
  const canSwitch = scopes.length > 1;

  return (
    <footer className="w-full h-10 bg-sidebar flex items-center gap-2 border-t px-3.5 text-sm text-muted-foreground select-none">
      <p className="truncate">
        Searching for{" "}
        <span className="text-foreground">&ldquo;{query}&rdquo;</span>
      </p>
      <div role="group" aria-label="Where to search" className="flex gap-1.5">
        {scopes.map((scope) => (
          <Badge
            key={scope.id}
            size="lg"
            variant={scope.id === active ? "info" : "secondary"}
            {...(canSwitch && {
              render: <button type="button" />,
              "aria-pressed": scope.id === active,
              onClick: () => onChange(scope.id),
              // Keeps the cursor in the search field, so typing can go on.
              onMouseDown: (event) => event.preventDefault(),
            })}
          >
            <span className="max-w-48 truncate">In {scope.name}</span>
          </Badge>
        ))}
      </div>
    </footer>
  );
}

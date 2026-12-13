import { Badge } from "@/components/ui/badge";

// Takes the place of the folder path while searching: what is searched for, and where.
export default function SearchScope({ query, scopes, active, onChange }) {
  const canSwitch = scopes.length > 1;

  return (
    <footer className="w-full h-10 bg-sidebar flex flex-row items-center gap-2 border-t px-3.5 text-sm text-muted-foreground select-none">
      Searching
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
              onMouseDown: (event) => event.preventDefault(),
            })}
          >
            <span className="max-w-48 truncate">{scope.name}</span>
          </Badge>
        ))}
      </div>
      for <span className="truncate text-foreground font-medium">{query}</span>
    </footer>
  );
}

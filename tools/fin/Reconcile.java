import java.util.Objects;

// Arguments come from the ledger and a normalized bank statement row.
public class Reconcile {
    public static void main(String[] args) {
        long expected = Long.parseLong(args[0]);
        long actual = Long.parseLong(args[1]);
        boolean matches = expected > 0 && expected == actual
                && !args[2].isBlank() && Objects.equals(args[2], args[3]);
        System.out.println(matches && "SETTLED".equals(args[4]) ? "RECONCILE" : "ESCALATE");
    }
}

package tinker.io;

import java.io.*;
import java.util.*;

/** Stands in for java.util.Scanner, because the engine's own one reads past the line you just typed. */
public class Scanner implements Iterator<String>, Closeable {
    private final Reader in;
    private final StringBuilder buf = new StringBuilder();
    private int pos = 0;
    private boolean ended = false, closed = false;
    private java.util.regex.Pattern delimiter = null;

    public Scanner(InputStream s) { in = new BufferedReader(new InputStreamReader(s)); }
    public Scanner(InputStream s, String charset) { this(s); }
    public Scanner(Reader r) { in = r; }
    public Scanner(String s) { in = new StringReader(s); }
    public Scanner(File f) throws FileNotFoundException { this(new FileInputStream(f)); }

    private void open() { if (closed) throw new IllegalStateException("Scanner closed"); }

    /** Reads up to the end of the next line. */
    private boolean fill() {
        if (ended) return false;
        if (pos > 4096) { buf.delete(0, pos); pos = 0; }
        try {
            int c, n = 0;
            while ((c = in.read()) >= 0) { buf.append((char) c); n++; if (c == '\n') return true; }
            ended = true;
            return n > 0;
        } catch (IOException e) { ended = true; return false; }
    }

    /** Finds the next token as {start, end}, or null at the end of the input. */
    private int[] token() {
        open();
        if (delimiter != null) return delimited();
        int i = pos;
        while (true) {
            while (i < buf.length() && Character.isWhitespace(buf.charAt(i))) i++;
            if (i < buf.length()) break;
            int left = i - pos;
            if (!fill()) return null;
            i = pos + left;
        }
        int e = i;
        while (true) {
            while (e < buf.length() && !Character.isWhitespace(buf.charAt(e))) e++;
            if (e < buf.length()) break;
            int s = i - pos, left = e - pos;
            if (!fill()) break;
            i = pos + s; e = pos + left;
        }
        return new int[] { i, e };
    }

    private int[] delimited() {
        while (true) {
            java.util.regex.Matcher m = delimiter.matcher(buf.substring(pos));
            int s = 0;
            if (m.lookingAt()) s = m.end();
            int from = s;
            boolean found = false;
            while (m.find(from)) { if (m.end() > m.start() && m.start() >= s) { found = true; break; } from = m.end() + 1; if (from > buf.length() - pos) break; }
            if (found && (m.end() < buf.length() - pos || ended)) return new int[] { pos + s, pos + m.start() };
            if (!fill()) return found ? new int[] { pos + s, pos + m.start() } : pos + s < buf.length() ? new int[] { pos + s, buf.length() } : null;
        }
    }

    private String peek() { int[] t = token(); return t == null ? null : buf.substring(t[0], t[1]); }

    public boolean hasNext() { return token() != null; }
    public String next() {
        int[] t = token();
        if (t == null) throw new NoSuchElementException();
        String s = buf.substring(t[0], t[1]);
        pos = t[1];
        return s;
    }

    public boolean hasNextLine() { open(); return pos < buf.length() || fill(); }
    public String nextLine() {
        open();
        if (pos >= buf.length() && !fill()) throw new NoSuchElementException("No line found");
        int e = buf.indexOf("\n", pos);
        while (e < 0) { if (!fill()) break; e = buf.indexOf("\n", pos); }
        int stop = e < 0 ? buf.length() : e;
        String s = buf.substring(pos, stop > pos && buf.charAt(stop - 1) == '\r' ? stop - 1 : stop);
        pos = e < 0 ? stop : e + 1;
        return s;
    }

    private interface Parse<T> { T of(String s); }
    private <T> T read(Parse<T> p) {
        String s = peek();
        if (s == null) throw new NoSuchElementException();
        T v;
        try { v = p.of(s); } catch (NumberFormatException e) { throw new InputMismatchException("For input string: \"" + s + "\""); }
        next();
        return v;
    }
    private <T> boolean can(Parse<T> p) {
        String s = peek();
        if (s == null) return false;
        try { p.of(s); return true; } catch (NumberFormatException e) { return false; }
    }
    private static Boolean bool(String s) {
        if (s.equalsIgnoreCase("true")) return true;
        if (s.equalsIgnoreCase("false")) return false;
        throw new NumberFormatException(s);
    }

    public int nextInt() { return read(s -> Integer.parseInt(s)); }
    public int nextInt(int radix) { return read(s -> Integer.parseInt(s, radix)); }
    public long nextLong() { return read(s -> Long.parseLong(s)); }
    public short nextShort() { return read(s -> Short.parseShort(s)); }
    public byte nextByte() { return read(s -> Byte.parseByte(s)); }
    public double nextDouble() { return read(s -> Double.parseDouble(s)); }
    public float nextFloat() { return read(s -> Float.parseFloat(s)); }
    public boolean nextBoolean() { return read(Scanner::bool); }
    public java.math.BigInteger nextBigInteger() { return read(s -> new java.math.BigInteger(s)); }
    public java.math.BigDecimal nextBigDecimal() { return read(s -> new java.math.BigDecimal(s)); }
    public boolean hasNextInt() { return can(s -> Integer.parseInt(s)); }
    public boolean hasNextLong() { return can(s -> Long.parseLong(s)); }
    public boolean hasNextDouble() { return can(s -> Double.parseDouble(s)); }
    public boolean hasNextFloat() { return can(s -> Float.parseFloat(s)); }
    public boolean hasNextBoolean() { return can(Scanner::bool); }

    public Scanner useDelimiter(String d) { delimiter = java.util.regex.Pattern.compile(d); return this; }
    public Scanner useDelimiter(java.util.regex.Pattern d) { delimiter = d; return this; }
    public Scanner useLocale(Locale l) { return this; }
    public void close() { if (!closed) { closed = true; try { in.close(); } catch (IOException e) { } } }
}

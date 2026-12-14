const ANDROID_PACKAGE_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

// Java reserved keywords/literals plus Kotlin hard keywords that Expo does not backtick-escape
// (`in`, `is`, `as`, `fun` are escaped by @expo/config-plugins and remain allowed, e.g. in.portlabs.pulse).
const RESERVED_SEGMENTS = new Set([
  "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class", "const", "continue", "default",
  "do", "double", "else", "enum", "extends", "final", "finally", "float", "for", "goto", "if", "implements", "import",
  "instanceof", "int", "interface", "long", "native", "new", "package", "private", "protected", "public", "return",
  "short", "static", "strictfp", "super", "switch", "synchronized", "this", "throw", "throws", "transient", "try",
  "void", "volatile", "while", "true", "false", "null",
  "object", "val", "var", "when", "typealias", "typeof",
]);

module.exports = ({ config }) => {
  const pkg = process.env.EXPO_PUBLIC_ANDROID_PACKAGE?.trim();
  if (!pkg) return config;

  if (!ANDROID_PACKAGE_RE.test(pkg)) {
    throw new Error(
      `Invalid EXPO_PUBLIC_ANDROID_PACKAGE "${pkg}": must be dot-separated Java identifiers (e.g. com.yourname.pulse).`,
    );
  }

  const reserved = pkg.split(".").find((segment) => RESERVED_SEGMENTS.has(segment));
  if (reserved) {
    throw new Error(
      `Invalid EXPO_PUBLIC_ANDROID_PACKAGE "${pkg}": segment "${reserved}" is a reserved Java/Kotlin keyword.`,
    );
  }

  // Spread `config` directly (never wrap in `{ expo: ... }`) so @expo/config's NON_STANDARD_SYMBOL stays intact for expo-doctor.
  return { ...config, android: { ...config.android, package: pkg } };
};

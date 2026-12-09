/**
 * CodeMirror 5 Syntax Mode for Sapl, Amanda, and Stage Formats (.cfp, .ama, .cfp_*, .jmvm)
 */
(function(mod) {
  if (typeof exports === "object" && typeof module === "object") {
    mod(require("codemirror"));
  } else if (typeof define === "function" && define.amd) {
    define(["codemirror"], mod);
  } else {
    mod(CodeMirror);
  }
})(function(CodeMirror) {
  "use strict";

  CodeMirror.defineMode("sapl", function() {
    const keywords = {
      "case": true, "of": true, "let": true, "in": true, "where": true,
      "nomatch": true, "if": true, "then": true, "else": true, "type": true,
      "seq": true, "readFile": true, "writeFile": true, "openFile": true,
      "closeFile": true, "readChar": true, "writeChar": true, "readLine": true,
      "printString": true, "printInt": true, "printChar": true, "error": true
    };

    const stageKeywords = {
      "eval": true, "thunk": true, "lazy": true, "closure": true
    };

    const builtins = {
      "True": true, "False": true, "Nil": true, "Cons": true
    };

    return {
      startState: function() {
        return { inString: false, inTripleString: false, inComment: false };
      },

      token: function(stream, state) {
        if (state.inTripleString) {
          while (!stream.eol()) {
            if (stream.match('"""')) {
              state.inTripleString = false;
              break;
            }
            stream.next();
          }
          return "string";
        }

        // Whitespace
        if (stream.eatSpace()) return null;

        const ch = stream.peek();

        // 1. Comments: || or //
        if (stream.match("||") || stream.match("//")) {
          stream.skipToEnd();
          return "comment";
        }

        // 2. Preprocessor: #import "..."
        if (stream.sol() && stream.match(/^#import\b/)) {
          return "def";
        }

        // 3a. Multiline string literals: """..."""
        if (stream.match('"""')) {
          state.inTripleString = true;
          while (!stream.eol()) {
            if (stream.match('"""')) {
              state.inTripleString = false;
              break;
            }
            stream.next();
          }
          return "string";
        }

        // 3. String literals: "..."
        if (ch === '"') {
          stream.next();
          while (!stream.eol()) {
            const nextCh = stream.next();
            if (nextCh === '"' && stream.string.charAt(stream.pos - 2) !== '\\') {
              break;
            }
          }
          return "string";
        }

        // 4. Character literals: 'c'
        if (ch === "'") {
          stream.next();
          while (!stream.eol()) {
            const nextCh = stream.next();
            if (nextCh === "'" && stream.string.charAt(stream.pos - 2) !== '\\') {
              break;
            }
          }
          return "string-2";
        }

        // 5. Strictness annotation: !ident or !
        if (ch === "!") {
          stream.next();
          if (stream.match(/^[a-zA-Z0-9_]+/)) {
            return "variable-3"; // Strict variable
          }
          return "operator";
        }

        // 6. Numbers (integers and floats)
        if (stream.match(/^[0-9]+(\.[0-9]+)?/)) {
          return "number";
        }

        // 7. Operators & Type definition symbols
        if (stream.match(/^::/) || stream.match(/^->/) || stream.match(/^<#>/) || stream.match(/^[=+\-*\/%<>|!&~]+/)) {
          return "operator";
        }

        // 8. Brackets
        if (/[\[\]{}()]/.test(ch)) {
          stream.next();
          return "bracket";
        }

        // 9. Identifiers (functions, constructors, keywords, stage keywords)
        if (stream.match(/^[a-zA-Z_][a-zA-Z0-9_]*/)) {
          const word = stream.current();
          if (keywords[word]) return "keyword";
          if (stageKeywords[word]) return "builtin";
          if (builtins[word]) return "atom";
          if (/^[A-Z]/.test(word)) return "variable-2"; // Constructor / Type name
          if (stream.sol()) return "def"; // Top-level definition
          return "variable";
        }

        stream.next();
        return null;
      },

      lineComment: "//"
    };
  });

  CodeMirror.defineMIME("text/x-sapl", "sapl");
  CodeMirror.defineMIME("text/x-amanda", "sapl");
});

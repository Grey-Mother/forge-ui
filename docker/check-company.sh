#!/bin/sh
# nginx writes COMPANY_NAME into an attribute of the page: refuse what would leave it or break the
# config, as the chart does. The chart allows only letters, digits, spaces and . _ -; busybox sh
# cannot match any letter, so here the characters that matter are refused instead.
case "$COMPANY_NAME" in
  *[\"\'\<\>\&\$\\\`\;\{\}]* | *"
"*)
    echo "COMPANY_NAME may have only letters, digits, spaces and . _ -, got: $COMPANY_NAME" >&2
    exit 1
    ;;
esac

"""Quartz events for live dictation. Typing a revision never uses the clipboard."""
import time

import AppKit
import Quartz as cg

_STATE = cg.kCGEventSourceStateCombinedSessionState
_MODIFIERS = (cg.kCGEventFlagMaskAlternate | cg.kCGEventFlagMaskCommand |
              cg.kCGEventFlagMaskControl | cg.kCGEventFlagMaskShift)


def wait_modifiers_released(timeout: float = 2.0):
    end = time.monotonic() + timeout
    while cg.CGEventSourceFlagsState(_STATE) & _MODIFIERS:
        if time.monotonic() >= end:
            raise OSError("A modifier is still held")
        time.sleep(0.01)


def _key(code, text=None, flags=0):
    for down in (True, False):
        event = cg.CGEventCreateKeyboardEvent(None, code, down)
        cg.CGEventSetFlags(event, flags)
        if text is not None:
            # Quartz counts UTF-16 code units, including both halves of emoji.
            cg.CGEventKeyboardSetUnicodeString(event, len(text.encode("utf-16-le")) // 2, text)
        cg.CGEventPost(cg.kCGHIDEventTap, event)
    time.sleep(0.002)


def type_text(text: str):
    for char in text:
        # Never synthesize Return, even if a terminal is unrecognized.
        _key(0, " " if char in "\r\n\t" else char)


def backspace(n: int):
    for _ in range(n):
        _key(51)


def paste_text(text: str, restore: bool = True):
    type_text(text)


paste_text_shift_insert = paste_text


def press_shift_enter():
    _key(36, flags=cg.kCGEventFlagMaskShift)


def copy_selection():
    wait_modifiers_released()
    _key(8, flags=cg.kCGEventFlagMaskCommand)


def _clipboard_get():
    return AppKit.NSPasteboard.generalPasteboard().stringForType_(AppKit.NSPasteboardTypeString)


def _clipboard_set(text: str) -> bool:
    board = AppKit.NSPasteboard.generalPasteboard()
    board.clearContents()
    return bool(board.setString_forType_(text, AppKit.NSPasteboardTypeString))

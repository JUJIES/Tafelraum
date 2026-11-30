#import <AppKit/AppKit.h>
#import <objc/runtime.h>

// AppKit can ask the delegate to terminate without sending a Tauri exit event.
extern bool tafelraum_request_saved_exit(void);

static NSApplicationTerminateReply shouldTerminate(id delegate, SEL selector, NSApplication *sender) {
    (void)delegate;
    (void)selector;
    (void)sender;
    return tafelraum_request_saved_exit() ? NSTerminateCancel : NSTerminateNow;
}

bool tafelraum_install_termination_guard(void) {
    id<NSApplicationDelegate> delegate = NSApp.delegate;
    SEL selector = @selector(applicationShouldTerminate:);
    if (!delegate || [delegate respondsToSelector:selector]) return false;
    struct objc_method_description method = protocol_getMethodDescription(@protocol(NSApplicationDelegate), selector, NO, YES);
    if (!method.types || !class_addMethod(object_getClass(delegate), selector, (IMP)shouldTerminate, method.types)) return false;
    // Refresh AppKit's cached delegate capabilities, preserving the runtime delegate.
    NSApp.delegate = nil;
    NSApp.delegate = delegate;
    return true;
}

// Relay the same AppKit action as Edit > Start Dictation to the key WebKit text responder.
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>

static BOOL IsTeacherDocument(NSURL *url) {
    return [url.scheme isEqualToString:@"http"]
        && [url.host isEqualToString:@"127.0.0.1"]
        && [url.port isEqualToNumber:@49317]
        && (url.path.length == 0 || [url.path isEqualToString:@"/"] || [url.path isEqualToString:@"/index.html"]);
}

@interface TafelraumChatDictation : NSObject <WKScriptMessageHandlerWithReply>
@end

@implementation TafelraumChatDictation
- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message
                 replyHandler:(void (^)(id _Nullable, NSString * _Nullable))reply {
    WKWebView *view = message.webView;
    NSWindow *window = view.window;
    NSResponder *responder = window.firstResponder;
    if (!message.frameInfo.isMainFrame || !IsTeacherDocument(message.frameInfo.request.URL)
        || !IsTeacherDocument(view.URL) || !NSApp.isActive || !window.isKeyWindow
        || ![responder isKindOfClass:NSView.class] || ![(NSView *)responder isDescendantOf:view]
        || ![responder conformsToProtocol:@protocol(NSTextInputClient)]
        || ![message.body isKindOfClass:NSString.class] || ![message.body isEqualToString:@"start"]) {
        reply(@NO, nil);
        return;
    }
    // The focused HTML field reaches WebKit's UI process asynchronously.
    // Starting before AppKit has its context makes Dictation reject the request.
    NSTextInputContext *context = ((NSView *)responder).inputContext;
    if (!context || context != NSTextInputContext.currentInputContext) {
        reply(@"waiting", nil);
        return;
    }
    SEL action = NSSelectorFromString(@"startDictation:");
    id target = [NSApp targetForAction:action to:nil from:nil];
    // WebKit exposes numeric NSNumber values as numbers, not as JS booleans.
    BOOL dispatched = target && [NSApp sendAction:action to:target from:nil];
    reply(dispatched ? @YES : @NO, nil);
}
@end

void tafelraum_install_chat_dictation(WKWebView *view, const char *js) {
    if (![NSApp respondsToSelector:NSSelectorFromString(@"startDictation:")]) {
        return;
    }
    WKContentWorld *world = [WKContentWorld worldWithName:@"TafelraumChatDictation"];
    WKUserContentController *controller = view.configuration.userContentController;
    [controller addScriptMessageHandlerWithReply:[TafelraumChatDictation new]
                                  contentWorld:world
                                           name:@"tafelraumChatDictation"];
    [controller addUserScript:[[WKUserScript alloc] initWithSource:[NSString stringWithUTF8String:js]
                                                    injectionTime:WKUserScriptInjectionTimeAtDocumentEnd
                                                 forMainFrameOnly:YES
                                                   inContentWorld:world]];
}

// Relay the same AppKit action as Edit > Start Dictation to the key WebKit text responder.
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>

static BOOL IsTeacherDocument(NSURL *url, NSNumber *port) {
    return [url.scheme isEqualToString:@"http"]
        && [url.host isEqualToString:@"127.0.0.1"]
        && [url.port isEqualToNumber:port]
        && (url.path.length == 0 || [url.path isEqualToString:@"/"] || [url.path isEqualToString:@"/index.html"]);
}

@interface TafelraumChatDictation : NSObject <WKScriptMessageHandlerWithReply>
@property(nonatomic, strong) NSNumber *port;
@end

@implementation TafelraumChatDictation
- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message
                 replyHandler:(void (^)(id _Nullable, NSString * _Nullable))reply {
    WKWebView *view = message.webView;
    NSWindow *window = view.window;
    NSResponder *responder = window.firstResponder;
    if (!message.frameInfo.isMainFrame || !IsTeacherDocument(message.frameInfo.request.URL, self.port)
        || !IsTeacherDocument(view.URL, self.port) || !NSApp.isActive || !window.isKeyWindow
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

void tafelraum_install_chat_dictation(WKWebView *view, const char *js, uint16_t port) {
    if (![NSApp respondsToSelector:NSSelectorFromString(@"startDictation:")]) {
        return;
    }
    WKContentWorld *world = [WKContentWorld worldWithName:@"TafelraumChatDictation"];
    WKUserContentController *controller = view.configuration.userContentController;
    TafelraumChatDictation *handler = [TafelraumChatDictation new];
    handler.port = @(port);
    NSString *script = [[NSString stringWithUTF8String:js] stringByReplacingOccurrencesOfString:@"__TEACHER_PORT__" withString:handler.port.stringValue];
    [controller addScriptMessageHandlerWithReply:handler
                                  contentWorld:world
                                           name:@"tafelraumChatDictation"];
    [controller addUserScript:[[WKUserScript alloc] initWithSource:script
                                                    injectionTime:WKUserScriptInjectionTimeAtDocumentEnd
                                                 forMainFrameOnly:YES
                                                   inContentWorld:world]];
}

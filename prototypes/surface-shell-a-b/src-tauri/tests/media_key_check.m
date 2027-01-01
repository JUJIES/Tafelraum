// Standalone AppKit test. No production key, Keychain access or network.
#import "../src/ai_keychain.m"
#include <assert.h>

static NSInteger nextStatus, requests;

@interface MockModels : NSURLProtocol
@end
@implementation MockModels
+ (BOOL)canInitWithRequest:(NSURLRequest *)request { return YES; }
+ (NSURLRequest *)canonicalRequestForRequest:(NSURLRequest *)request { return request; }
- (void)stopLoading {}
- (void)startLoading {
    requests++;
    assert([self.request.URL.absoluteString isEqual:@"https://api.openai.com/v1/models"]);
    assert([self.request.HTTPMethod isEqual:@"GET"] && !self.request.HTTPBody && !self.request.HTTPBodyStream);
    assert([[self.request valueForHTTPHeaderField:@"Authorization"] isEqual:@"Bearer sk-synthetic-test-only"]);
    NSHTTPURLResponse *response = [[NSHTTPURLResponse alloc] initWithURL:self.request.URL
        statusCode:nextStatus HTTPVersion:@"HTTP/1.1" headerFields:nil];
    [self.client URLProtocol:self didReceiveResponse:response cacheStoragePolicy:NSURLCacheStorageNotAllowed];
    [self.client URLProtocolDidFinishLoading:self];
}
@end

@interface MockCheck : TRKeyCheck
@end
@implementation MockCheck
- (NSURLSessionConfiguration *)configuration {
    NSURLSessionConfiguration *config = [super configuration];
    assert(!config.URLCache && !config.URLCredentialStorage && !config.HTTPCookieStorage);
    config.protocolClasses = @[MockModels.class];
    return config;
}
@end

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        for (int english = 0; english <= 1; english++) {
            NSAlert *alert = [NSAlert new];
            NSSecureTextField *field = [NSSecureTextField new];
            TRKeyCheck *ui = attachKeyCheck(alert, field, english);
            [alert layout];
            assert(!ui.button.enabled);
            NSNotification *change = [NSNotification notificationWithName:NSControlTextDidChangeNotification object:field];
            field.stringValue = @"wrong";
            [ui controlTextDidChange:change];
            assert(ui.button.enabled);
            [ui check:nil];
            assert(!ui.task && ui.result.stringValue.length);
            MockCheck *check = [MockCheck new];
            check.field = field;
            check.result = ui.result;
            check.button = ui.button;
            check.english = english;
            field.stringValue = @"sk-synthetic-test-only";
            for (NSNumber *code in @[@200,@401,@403,@429,@503]) {
                nextStatus = code.integerValue;
                [check check:nil];
                assert(!check.button.enabled);
                NSDate *limit = [NSDate dateWithTimeIntervalSinceNow:3];
                while (check.task && limit.timeIntervalSinceNow > 0) {
                    [NSRunLoop.currentRunLoop runMode:NSModalPanelRunLoopMode beforeDate:limit];
                }
                assert(check.button.enabled && !check.task);
                assert([ui.result.stringValue isEqual:checkMessage(nextStatus,english)]);
                assert(![ui.result.stringValue containsString:field.stringValue]);
            }
            field.stringValue = @"";
            [check controlTextDidChange:change];
            assert(!ui.button.enabled && !ui.result.stringValue.length);
        }
        assert(requests == 10);
    }
}

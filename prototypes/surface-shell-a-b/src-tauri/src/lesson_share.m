#import <AppKit/AppKit.h>

// AppKit keeps weak delegates. Own one picker through the service callback.
typedef void (*ShareCompletion)(void *, int);
@interface TRLessonShare : NSObject <NSSharingServicePickerDelegate, NSSharingServiceDelegate>
@property(nonatomic, strong) NSSharingServicePicker *picker;
@property(nonatomic, strong) NSSharingService *service;
@property(nonatomic) ShareCompletion completion;
@property(nonatomic) void *context;
@end

static TRLessonShare *currentShare;

@implementation TRLessonShare
- (void)finish:(int)result {
    if (currentShare != self) return;
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    [[NSNotificationCenter defaultCenter] removeObserver:self];
    self.picker.delegate = nil;
    self.service.delegate = nil;
    self.completion(self.context, result);
    currentShare = nil;
}

- (void)expire {
    NSSharingServicePicker *picker = self.picker;
    [self finish:-1];
    if (@available(macOS 13, *)) [picker close];
}

- (void)windowClosed:(NSNotification *)note {
    [self finish:0];
}

- (id<NSSharingServiceDelegate>)sharingServicePicker:(NSSharingServicePicker *)picker
                          delegateForSharingService:(NSSharingService *)service {
    self.service = service;
    return self;
}

- (void)sharingServicePicker:(NSSharingServicePicker *)picker
     didChooseSharingService:(NSSharingService *)service {
    if (!service) [self finish:0];
}

- (void)sharingService:(NSSharingService *)service didShareItems:(NSArray *)items {
    [self finish:1];
}

- (void)sharingService:(NSSharingService *)service didFailToShareItems:(NSArray *)items error:(NSError *)error {
    [self finish:([error.domain isEqualToString:NSCocoaErrorDomain] && error.code == NSUserCancelledError) ? 0 : -1];
}
@end

// Called on the main thread via Tauri's with_webview. Coordinates are fractions
// of the webview, independent of WebKit zoom, backing scale and title bar.
void tafelraum_share(void *rawView, const char *path, const double *anchor,
                     void *context, ShareCompletion completion) {
    NSView *view = (__bridge NSView *)rawView;
    if (!view.window || currentShare) { completion(context, -1); return; }
    NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
    NSRect bounds = view.bounds;
    NSRect rect = NSMakeRect(anchor[0] * bounds.size.width,
        (view.isFlipped ? anchor[1] : 1 - anchor[1] - anchor[3]) * bounds.size.height,
        anchor[2] * bounds.size.width, anchor[3] * bounds.size.height);
    TRLessonShare *session = [TRLessonShare new];
    session.context = context;
    session.completion = completion;
    currentShare = session;
    @try {
        session.picker = [[NSSharingServicePicker alloc] initWithItems:@[url]];
        session.picker.delegate = session;
        [[NSNotificationCenter defaultCenter] addObserver:session selector:@selector(windowClosed:)
            name:NSWindowWillCloseNotification object:view.window];
        // Bound lifetime even for third-party services that never call back.
        [session performSelector:@selector(expire) withObject:nil afterDelay:600];
        [session.picker showRelativeToRect:rect ofView:view preferredEdge:NSMaxYEdge];
    } @catch (NSException *exception) {
        [session finish:-1];
    }
}

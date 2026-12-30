#import <AppKit/AppKit.h>
#import <Security/Security.h>

// The desktop parent owns the service, random encryption keys and password
// entry. Neither the renderer nor the child can supply password bytes to save.
static NSDictionary *site_item(NSString *account, bool password) {
    NSString *bundle = NSBundle.mainBundle.bundleIdentifier;
    return @{(__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
             (__bridge id)kSecAttrService: [bundle stringByAppendingString:password ? @".website-login.v1" : @".website-key.v1"],
             (__bridge id)kSecAttrAccount: account,
             (__bridge id)kSecAttrSynchronizable: @NO};
}

static OSStatus put(NSDictionary *item, NSData *bytes) {
    NSDictionary *changes = @{(__bridge id)kSecValueData: bytes};
    NSMutableDictionary *entry = [item mutableCopy];
    [entry addEntriesFromDictionary:changes];
    OSStatus status = SecItemAdd((__bridge CFDictionaryRef)entry, NULL);
    if (status == errSecDuplicateItem)
        status = SecItemUpdate((__bridge CFDictionaryRef)item, (__bridge CFDictionaryRef)changes);
    return status;
}

static NSData *ask(NSString *host, bool english) {
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = english ? @"Save website login in Keychain" : @"Website-Zugang im Schlüsselbund speichern";
    alert.informativeText = [NSString stringWithFormat:english ?
        @"Tafelraum can sign you in automatically on https://%@. Only enter the login for this site." :
        @"Tafelraum kann dich auf https://%@ automatisch anmelden. Gib nur die Zugangsdaten dieser Website ein.", host];
    NSTextField *user = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 40, 340, 26)];
    NSSecureTextField *secret = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(0, 4, 340, 26)];
    user.placeholderString = english ? @"Username or email" : @"Benutzername oder E-Mail";
    secret.placeholderString = english ? @"Password" : @"Passwort";
    NSView *fields = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 340, 70)];
    [fields addSubview:user];
    [fields addSubview:secret];
    user.nextKeyView = secret;
    alert.accessoryView = fields;
    [alert addButtonWithTitle:english ? @"Save" : @"Speichern"];
    [alert addButtonWithTitle:english ? @"Cancel" : @"Abbrechen"];
    alert.window.initialFirstResponder = user;
    if ([alert runModal] != NSAlertFirstButtonReturn || !user.stringValue.length || !secret.stringValue.length) return nil;
    return [NSJSONSerialization dataWithJSONObject:@[user.stringValue, secret.stringValue] options:0 error:nil];
}

// 1 create/read site key, 2 read login, 3 manage login, 4 forget login, 5 forget key.
size_t teacher_site_item(const char *scope, const char *domain, int operation, bool english,
                         unsigned char *destination, size_t capacity) {
    @autoreleasepool {
        NSString *host = [NSString stringWithUTF8String:domain];
        NSString *account = [NSString stringWithFormat:@"%s@%@", scope, host];
        NSDictionary *item = site_item(account, operation >= 2 && operation <= 4);
        if (operation == 4 || operation == 5) {
            OSStatus status = SecItemDelete((__bridge CFDictionaryRef)item);
            return status == errSecSuccess || status == errSecItemNotFound ? 1 : 0;
        }
        if (operation == 3) {
            __block NSData *login;
            dispatch_sync(dispatch_get_main_queue(), ^{ login = ask(host, english); });
            return login && login.length <= capacity && put(item, login) == errSecSuccess ? 1 : 0;
        }
        if (operation != 1 && operation != 2) return 0;
        NSMutableDictionary *query = [item mutableCopy];
        query[(__bridge id)kSecReturnData] = @YES;
        CFTypeRef value = NULL;
        OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &value);
        NSData *bytes = CFBridgingRelease(value);
        if (operation == 1 && status == errSecItemNotFound) {
            NSMutableData *key = [NSMutableData dataWithLength:32];
            if (SecRandomCopyBytes(kSecRandomDefault, 32, key.mutableBytes) != errSecSuccess) return 0;
            NSMutableDictionary *entry = [item mutableCopy];
            entry[(__bridge id)kSecValueData] = key;
            if (SecItemAdd((__bridge CFDictionaryRef)entry, NULL) != errSecSuccess) return 0;
            bytes = key;
        } else if (status != errSecSuccess) return 0;
        if (!bytes.length || bytes.length > capacity || (operation == 1 && bytes.length != 32)) return 0;
        memcpy(destination, bytes.bytes, bytes.length);
        return bytes.length;
    }
}
